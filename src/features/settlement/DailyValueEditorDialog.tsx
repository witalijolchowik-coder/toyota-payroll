import { useState, type FormEvent } from 'react';
import RestartAltOutlined from '@mui/icons-material/RestartAltOutlined';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';

import {
  AbsenceMenuItem,
  AbsenceOptionContent,
} from '../../components/absences/AbsenceOptionContent';
import { ABSENCE_SELECT_MENU_PROPS } from '../../components/absences/absenceSelect';
import { ExactTimeField } from '../../components/forms/ExactDateTimeField';
import { useCalendarAppearance } from '../../hooks/useCalendarAppearance';
import { useTranslations } from '../../hooks/useTranslations';
import { interpolate } from '../../i18n/pl';
import {
  DailyValueServiceError,
  type DailyValueServiceErrorCode,
} from '../../services/dailyValueService';
import type {
  Absence,
  ActualWorkingShift,
  Employee,
  ScheduleCorrection,
  ShiftInterval,
  WorkTimeCorrectionInput,
} from '../../types/firestore';
import { ABSENCE_CODES, type AbsenceCode } from '../../utils/absences';
import {
  intervalHours,
  octoberRollbackRepeatedHours,
  isValidClockTime,
  resolveDailyWorkTimeDeviation,
  resolvePlanToFactOutcomes,
} from '../../utils/payroll';
import { plannedNightContext } from '../../utils/payroll/plannedNightContext';
import type { PlannedScheduleDay } from '../../utils/schedule';
import {
  balancePlannedInterval,
  resolveBalanceSourceDeviation,
} from '../../utils/payroll/balanceSourceDeviation';
import type { CalendarAppearanceColors } from '../../utils/calendarAppearance';
import {
  decideDailyValueMutation,
  parseDailyHoursInput,
  type DailyHoursValidationError,
} from './dailyValueEntry';
import type { CalendarDay, SettlementCellValue } from './monthUtils';

interface DailyValueEditorDialogProps {
  employee: Employee;
  day: CalendarDay;
  value: SettlementCellValue;
  hasGoverningAbsence: boolean;
  governingAbsence?: Absence | null;
  plannedDay?: PlannedScheduleDay;
  shiftIntervals: Record<ActualWorkingShift, ShiftInterval>;
  activeScheduleCorrection?: ScheduleCorrection | null;
  onClose: () => void;
  onSave: (
    hours: number,
    note: string | null,
    workTimeCorrection: WorkTimeCorrectionInput | null,
  ) => Promise<void>;
  onClear: () => Promise<void>;
  onSaveScheduleCorrection: (
    shift: ActualWorkingShift,
    plannedHours: number,
    note: string | null,
  ) => Promise<void>;
  onResetScheduleCorrection: () => Promise<void>;
  onWorkTimeCommitted: (operation: 'saved' | 'cleared') => Promise<void>;
  onSaveAbsence: (code: AbsenceCode, note: string | null) => Promise<void>;
}

const dateFormatter = new Intl.DateTimeFormat('pl-PL', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  timeZone: 'UTC',
});

export function DailyValueEditorDialog({
  employee,
  day,
  value,
  hasGoverningAbsence,
  governingAbsence = null,
  plannedDay,
  shiftIntervals,
  activeScheduleCorrection = null,
  onClose,
  onSave,
  onClear,
  onSaveScheduleCorrection,
  onResetScheduleCorrection,
  onWorkTimeCommitted,
  onSaveAbsence,
}: DailyValueEditorDialogProps) {
  const t = useTranslations();
  const { palette } = useCalendarAppearance();
  const facts = value.balanceSourceFacts;
  const sourcePlan = facts ? balancePlannedInterval(facts) : null;
  const isNormativeWorkingDay =
    facts && !activeScheduleCorrection && !plannedDay?.brigadeScheduled
      ? facts.planned_hours > 0
      : plannedDay
        ? plannedDay.status === 'WORKING' || plannedDay.status === 'BHP'
        : day.isWorkingDay;
  const isExtraWorkDay =
    value.workTimeCorrection?.workContext === 'EXTRA' || !isNormativeWorkingDay;
  const plannedHours =
    facts && !activeScheduleCorrection && !plannedDay?.brigadeScheduled
      ? facts.planned_hours
      : (plannedDay?.hours ?? (day.isWorkingDay ? 8 : 0));
  const defaultHours =
    value.kind === 'empty' ? plannedHours : (value.hours ?? plannedHours);
  const plannedShiftFromSchedule = plannedDay?.shift ?? '';
  const [tab, setTab] = useState<'hours' | 'absence'>(
    hasGoverningAbsence ? 'absence' : 'hours',
  );
  const input = defaultHours.toString();
  const [note, setNote] = useState(
    () => value.coordinatorNote ?? governingAbsence?.note ?? '',
  );
  const initialPlannedShift = isExtraWorkDay
    ? ''
    : activeScheduleCorrection || plannedDay?.brigadeScheduled
      ? plannedShiftFromSchedule
      : (value.workTimeCorrection?.plannedShift ??
        (facts ? (sourcePlan?.shift ?? '') : plannedShiftFromSchedule));
  const [plannedShift, setPlannedShift] = useState<ActualWorkingShift | ''>(
    initialPlannedShift,
  );
  const initialStart =
    value.workTimeCorrection?.actualStartTime ??
    (value.kind === 'imported-override'
      ? ''
      : facts
        ? (facts.actual_start_time ?? '')
        : '');
  const initialEnd =
    value.workTimeCorrection?.actualEndTime ??
    (value.kind === 'imported-override'
      ? ''
      : facts
        ? (facts.actual_end_time ?? '')
        : '');
  const [actualStartTime, setActualStartTime] = useState(initialStart);
  const [actualEndTime, setActualEndTime] = useState(initialEnd);
  const sourceTimesUnchanged =
    value.kind === 'imported' &&
    !value.workTimeCorrection &&
    !!facts &&
    actualStartTime === initialStart &&
    actualEndTime === initialEnd;
  const [absenceCode, setAbsenceCode] = useState<AbsenceCode>(
    () => (governingAbsence?.absenceCode as AbsenceCode | undefined) ?? 'L4',
  );
  const [replacementConfirmed, setReplacementConfirmed] = useState(false);
  const [validationError, setValidationError] =
    useState<DailyHoursValidationError | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const employeeName = `${employee.lastName} ${employee.firstName}`;
  const plannedInterval =
    plannedDay?.brigadeScheduled &&
    plannedShift === plannedDay.shift &&
    plannedDay.plannedStartTime &&
    plannedDay.plannedEndTime
      ? {
          startTime: plannedDay.plannedStartTime,
          endTime: plannedDay.plannedEndTime,
        }
      : isNormativeWorkingDay && plannedShift
        ? shiftIntervals[plannedShift]
        : sourceTimesUnchanged
          ? sourcePlan
          : null;
  const selectedPlannedHours = plannedInterval
    ? intervalHours(plannedInterval)
    : plannedHours;
  const parsedHours = parseDailyHoursInput(input);
  const inferredActual =
    actualStartTime && actualEndTime
      ? {
          startTime: actualStartTime,
          endTime: actualEndTime,
        }
      : null;
  const scheduleNeedsSave =
    isNormativeWorkingDay && plannedShift !== initialPlannedShift;
  const scheduleOnly = scheduleNeedsSave && !actualStartTime && !actualEndTime;
  const timeValidationError = Boolean(
    inferredActual &&
    (!isValidClockTime(inferredActual.startTime) ||
      !isValidClockTime(inferredActual.endTime)),
  );
  const actualTotal = sourceTimesUnchanged
    ? facts!.credited_hours
    : value.kind === 'imported-override' &&
        !value.workTimeCorrection &&
        actualStartTime === initialStart &&
        actualEndTime === initialEnd
      ? defaultHours
      : inferredActual && !timeValidationError
        ? intervalHours(inferredActual) +
          octoberRollbackRepeatedHours(
            day.isoDate,
            plannedInterval,
            inferredActual,
          )
        : value.kind === 'manual'
          ? (value.hours ?? 0)
          : 0;
  const effectiveParsedHours = timeValidationError
    ? parsedHours
    : ({ kind: 'value', hours: actualTotal } as const);
  const canResolveWorkTime =
    Boolean(inferredActual) &&
    !timeValidationError &&
    (isExtraWorkDay || Boolean(plannedInterval && plannedShift));
  const workTimePreview = sourceTimesUnchanged
    ? resolveBalanceSourceDeviation(facts!, {
        recordedAttendance: {
          date: day.isoDate,
          creditedHours: facts!.credited_hours,
        },
        nightAllowanceReviewReason: plannedDay?.nightAllowanceReviewReason,
        planned: plannedInterval
          ? { ...plannedInterval, shift: plannedShift || null }
          : null,
        plannedHours: selectedPlannedHours,
        isWorkingDay: isNormativeWorkingDay && !isExtraWorkDay,
        isSaturday: day.date.getUTCDay() === 6,
        isSunday: day.date.getUTCDay() === 0,
        isPublicHoliday: day.isHoliday,
      }).deviation
    : inferredActual && canResolveWorkTime
      ? resolveDailyWorkTimeDeviation({
          recordedAttendance: { date: day.isoDate, creditedHours: actualTotal },
          ...plannedNightContext(plannedDay),
          nightAllowanceReviewReason: plannedDay?.nightAllowanceReviewReason,
          planned:
            plannedInterval && plannedShift
              ? { shift: plannedShift, ...plannedInterval }
              : null,
          actual: inferredActual,
          isWorkingDay: isNormativeWorkingDay && !isExtraWorkDay,
          isSaturday: day.date.getUTCDay() === 6,
          isSunday: day.date.getUTCDay() === 0,
          isPublicHoliday: day.isHoliday,
        })
      : null;
  const outcomes =
    inferredActual && canResolveWorkTime
      ? resolvePlanToFactOutcomes({
          planned:
            plannedInterval && plannedShift
              ? { shift: plannedShift, ...plannedInterval }
              : null,
          actual: inferredActual,
          isWorkingDay: isNormativeWorkingDay && !isExtraWorkDay,
          isSaturday: day.date.getUTCDay() === 6,
          isSunday: day.date.getUTCDay() === 0,
          isPublicHoliday: day.isHoliday,
        })
      : [];
  const interpretation =
    workTimePreview?.unresolved || outcomes.includes('REQUIRES_REVIEW')
      ? {
          label: t.settlement.editor.workTime.interpretation.review,
          colors: palette.requiresReview,
        }
      : outcomes.includes('WORKED_MORE')
        ? {
            label: t.settlement.editor.workTime.interpretation.overtime,
            colors: palette.overtime50,
          }
        : outcomes.includes('WORKED_LESS')
          ? {
              label: t.settlement.editor.workTime.interpretation.shortage,
              colors: palette.shortage,
            }
          : outcomes.includes('DIFFERENT_INTERVAL')
            ? {
                label: t.settlement.editor.workTime.interpretation.review,
                colors: palette.requiresReview,
              }
            : {
                label: t.settlement.editor.workTime.interpretation.matches,
                colors: palette.worked,
              };
  const hasExplicitHours =
    value.kind === 'manual' ||
    value.kind === 'imported' ||
    value.kind === 'imported-override';
  const confirmedImportedL4 =
    governingAbsence?.absenceCode === 'L4' &&
    governingAbsence.source === 'absence_import';
  const multiDayAbsence = Boolean(
    governingAbsence && governingAbsence.startDate !== governingAbsence.endDate,
  );
  const replacementRequired = hasExplicitHours || Boolean(governingAbsence);
  const hasImportedAttendance =
    value.kind === 'imported' || value.kind === 'imported-override';

  const clearValue = async () => {
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await onClear();
      await onWorkTimeCommitted('cleared');
      onClose();
    } catch (error) {
      setSubmitError(serviceErrorMessage(error, 'clear', t));
    } finally {
      setIsSubmitting(false);
    }
  };

  const resetScheduleCorrection = async () => {
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      await onResetScheduleCorrection();
      await onWorkTimeCommitted('saved');
      onClose();
    } catch (error) {
      setSubmitError(serviceErrorMessage(error, 'save', t));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (tab === 'absence') {
      if (confirmedImportedL4 || (replacementRequired && !replacementConfirmed))
        return;
      setIsSubmitting(true);
      setSubmitError(null);
      try {
        await onSaveAbsence(absenceCode, note.trim() || null);
        onClose();
      } catch {
        setSubmitError(t.settlement.editor.errors.absenceSave);
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (confirmedImportedL4 || (hasGoverningAbsence && !replacementConfirmed))
      return;
    if (effectiveParsedHours.kind === 'error') {
      setValidationError(effectiveParsedHours.code);
      return;
    }
    if (
      timeValidationError ||
      (!inferredActual && !scheduleOnly) ||
      (isNormativeWorkingDay && (!plannedShift || !plannedInterval))
    )
      return;
    const normalizedNote = note.trim() || null;
    if (scheduleOnly && plannedShift) {
      setIsSubmitting(true);
      setSubmitError(null);
      try {
        await onSaveScheduleCorrection(
          plannedShift,
          selectedPlannedHours,
          normalizedNote,
        );
        await onWorkTimeCommitted('saved');
        onClose();
      } catch (error) {
        setSubmitError(serviceErrorMessage(error, 'save', t));
      } finally {
        setIsSubmitting(false);
      }
      return;
    }
    let mutation = decideDailyValueMutation({
      parsed: effectiveParsedHours,
      currentKind: value.kind,
      currentHours: value.hours,
      currentNote: value.coordinatorNote,
      nextNote: normalizedNote,
      fallbackHours:
        hasGoverningAbsence &&
        value.kind !== 'imported' &&
        value.kind !== 'imported-override'
          ? null
          : value.fallbackHours,
    });
    const importedTimesChanged =
      hasImportedAttendance &&
      (actualStartTime !== initialStart || actualEndTime !== initialEnd);
    const needsCorrection =
      Boolean(inferredActual && !hasImportedAttendance) ||
      importedTimesChanged ||
      (hasImportedAttendance && Boolean(value.workTimeCorrection)) ||
      (!sourceTimesUnchanged &&
        (isExtraWorkDay ||
          (effectiveParsedHours.kind === 'value' &&
            plannedInterval &&
            (effectiveParsedHours.hours !== selectedPlannedHours ||
              actualStartTime !== plannedInterval.startTime ||
              actualEndTime !== plannedInterval.endTime))));
    const currentCorrection = value.workTimeCorrection;
    const correctionDetailsChanged = needsCorrection
      ? !currentCorrection ||
        (currentCorrection.workContext ?? 'NORMATIVE') !==
          (isExtraWorkDay ? 'EXTRA' : 'NORMATIVE') ||
        currentCorrection.plannedShift !==
          (isExtraWorkDay ? null : plannedShift || null) ||
        currentCorrection.plannedStartTime !==
          (plannedInterval?.startTime ?? null) ||
        currentCorrection.plannedEndTime !==
          (plannedInterval?.endTime ?? null) ||
        currentCorrection.actualStartTime !== actualStartTime ||
        currentCorrection.actualEndTime !== actualEndTime
      : Boolean(currentCorrection);
    if (hasImportedAttendance && needsCorrection && mutation === 'clear') {
      mutation =
        correctionDetailsChanged ||
        normalizedNote !== value.coordinatorNote ||
        (effectiveParsedHours.kind === 'value' &&
          effectiveParsedHours.hours !== value.hours)
          ? 'save'
          : 'none';
    }
    if (
      correctionDetailsChanged &&
      (importedTimesChanged ||
        (!hasImportedAttendance &&
          inferredActual &&
          (actualStartTime !== initialStart || actualEndTime !== initialEnd)))
    ) {
      mutation = 'save';
    } else if (
      mutation === 'none' &&
      correctionDetailsChanged &&
      (isExtraWorkDay ||
        value.kind === 'manual' ||
        value.kind === 'imported-override')
    ) {
      mutation = 'save';
    }
    if (mutation === 'none' && !scheduleNeedsSave) return onClose();
    if (effectiveParsedHours.kind !== 'value' || !inferredActual) return;

    setIsSubmitting(true);
    setSubmitError(null);
    try {
      if (scheduleNeedsSave && plannedShift) {
        await onSaveScheduleCorrection(
          plannedShift,
          selectedPlannedHours,
          normalizedNote,
        );
      }
      if (mutation === 'clear') {
        await onClear();
      } else if (mutation === 'save') {
        await onSave(
          effectiveParsedHours.hours,
          normalizedNote,
          needsCorrection
            ? {
                workContext: isExtraWorkDay ? 'EXTRA' : 'NORMATIVE',
                plannedShift: isExtraWorkDay ? null : plannedShift || null,
                plannedStartTime: plannedInterval?.startTime ?? null,
                plannedEndTime: plannedInterval?.endTime ?? null,
                actualStartTime: inferredActual.startTime,
                actualEndTime: inferredActual.endTime,
                classificationOverride: null,
              }
            : null,
        );
      }
      await onWorkTimeCommitted(mutation === 'clear' ? 'cleared' : 'saved');
      onClose();
    } catch (error) {
      setSubmitError(serviceErrorMessage(error, 'save', t));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      open
      onClose={isSubmitting ? undefined : onClose}
      fullWidth
      maxWidth="md"
      slotProps={{
        paper: {
          sx: {
            maxHeight: '92dvh',
            width: { xs: 'calc(100% - 24px)', sm: 760 },
          },
        },
      }}
    >
      <form onSubmit={handleSubmit} noValidate>
        <DialogTitle sx={{ pb: 0.5 }}>{t.settlement.editor.title}</DialogTitle>
        <DialogContent>
          <Stack spacing={1.75} sx={{ pt: 0.5 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              {interpolate(t.settlement.editor.description, {
                employee: employeeName,
                date: dateFormatter.format(day.date),
              })}
            </Typography>
            <Tabs
              value={tab}
              onChange={(_, value: 'hours' | 'absence') => setTab(value)}
            >
              <Tab value="hours" label={t.settlement.editor.tabs.hours} />
              <Tab value="absence" label={t.settlement.editor.tabs.absence} />
            </Tabs>
            {submitError ? <Alert severity="error">{submitError}</Alert> : null}

            {tab === 'hours' ? (
              <>
                {hasGoverningAbsence ? (
                  <>
                    <Alert severity={confirmedImportedL4 ? 'info' : 'warning'}>
                      {multiDayAbsence
                        ? t.settlement.editor.multiDayAbsenceReadOnly
                        : confirmedImportedL4
                          ? t.settlement.editor.confirmedL4ReadOnly
                          : t.settlement.editor.hoursAbsenceConflict}
                    </Alert>
                    {!confirmedImportedL4 && !multiDayAbsence ? (
                      <FormControlLabel
                        control={
                          <Checkbox
                            checked={replacementConfirmed}
                            onChange={(_, checked) =>
                              setReplacementConfirmed(checked)
                            }
                          />
                        }
                        label={t.settlement.editor.confirmReplacement}
                      />
                    ) : null}
                  </>
                ) : null}
                <Stack spacing={1.5}>
                  {isExtraWorkDay ? (
                    <Alert severity="info">
                      {t.settlement.editor.workTime.extraWorkDay}
                    </Alert>
                  ) : !plannedShift ? (
                    <Alert severity="warning">
                      {t.settlement.editor.workTime.unresolvedShift}
                    </Alert>
                  ) : null}
                  {isNormativeWorkingDay ? (
                    <Box
                      sx={{
                        bgcolor: 'grey.50',
                        border: 1,
                        borderColor: 'divider',
                        borderRadius: 2,
                        display: 'grid',
                        gap: 1.25,
                        gridTemplateColumns: {
                          xs: '1fr',
                          sm: 'minmax(220px, 0.8fr) minmax(0, 1fr)',
                        },
                        p: 1.5,
                      }}
                    >
                      <TextField
                        select
                        size="small"
                        label={t.settlement.editor.workTime.plannedShift}
                        value={plannedShift}
                        onChange={(event) =>
                          setPlannedShift(
                            event.target.value as ActualWorkingShift,
                          )
                        }
                      >
                        <MenuItem value="FIRST">
                          {t.organization.actualWorkingShifts.FIRST}
                        </MenuItem>
                        <MenuItem value="SECOND">
                          {t.organization.actualWorkingShifts.SECOND}
                        </MenuItem>
                        <MenuItem value="NIGHT">
                          {t.organization.actualWorkingShifts.NIGHT}
                        </MenuItem>
                      </TextField>
                      <Box
                        sx={{
                          alignSelf: 'center',
                          minWidth: 0,
                          px: { xs: 0.25, sm: 1 },
                        }}
                      >
                        <Typography
                          variant="overline"
                          color="text.secondary"
                          sx={{ fontWeight: 700 }}
                        >
                          {t.settlement.editor.workTime.planSummary}
                        </Typography>
                        <Typography variant="body2" sx={{ fontWeight: 700 }}>
                          {plannedInterval
                            ? `${plannedInterval.startTime}–${plannedInterval.endTime} · ${formatHours(selectedPlannedHours)} h`
                            : '—'}
                        </Typography>
                      </Box>
                    </Box>
                  ) : null}
                  {isNormativeWorkingDay && activeScheduleCorrection ? (
                    <Alert
                      severity="info"
                      action={
                        <Button
                          color="inherit"
                          size="small"
                          startIcon={<RestartAltOutlined />}
                          onClick={() => void resetScheduleCorrection()}
                          disabled={isSubmitting}
                        >
                          {t.settlement.editor.workTime.resetSchedule}
                        </Button>
                      }
                    >
                      {t.settlement.editor.workTime.scheduleCorrectionActive}
                    </Alert>
                  ) : null}
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                    <ExactTimeField
                      label={t.settlement.editor.workTime.actualStart}
                      value={actualStartTime}
                      onValueChange={setActualStartTime}
                      error={timeValidationError}
                      helperText={
                        timeValidationError
                          ? t.settlement.editor.workTime.invalidTime
                          : t.settlement.editor.workTime.optional
                      }
                      invalidMessage={t.input.exactTimeInvalid}
                      pickerLabel={t.input.openTimePicker}
                    />
                    <ExactTimeField
                      label={t.settlement.editor.workTime.actualEnd}
                      value={actualEndTime}
                      onValueChange={setActualEndTime}
                      error={timeValidationError}
                      helperText={t.settlement.editor.workTime.optional}
                      invalidMessage={t.input.exactTimeInvalid}
                      pickerLabel={t.input.openTimePicker}
                    />
                  </Stack>
                  {workTimePreview ? (
                    <Box
                      sx={{
                        border: 1,
                        borderColor: 'divider',
                        borderRadius: 2,
                        overflow: 'hidden',
                      }}
                    >
                      <Typography
                        variant="subtitle2"
                        sx={{ fontWeight: 800, px: 1.5, pt: 1.25 }}
                      >
                        {t.settlement.editor.workTime.resultSummary}
                      </Typography>
                      <Box
                        sx={{
                          display: 'grid',
                          gap: 1,
                          gridTemplateColumns: {
                            xs: 'repeat(2, minmax(0, 1fr))',
                            sm: 'repeat(5, minmax(0, 1fr))',
                          },
                          p: 1.5,
                        }}
                      >
                        <WorkTimeMetric
                          testId="worked-hours"
                          label={t.settlement.editor.workTime.metrics.worked}
                          hours={actualTotal}
                          colors={palette.worked}
                        />
                        <WorkTimeMetric
                          testId="shortage-hours"
                          label={t.settlement.editor.workTime.metrics.shortage}
                          hours={workTimePreview.privateTimeHours}
                          colors={palette.shortage}
                        />
                        <WorkTimeMetric
                          testId="overtime-50-hours"
                          label={
                            t.settlement.editor.workTime.metrics.overtime50
                          }
                          hours={workTimePreview.overtime50Hours}
                          colors={palette.overtime50}
                        />
                        <WorkTimeMetric
                          testId="overtime-100-hours"
                          label={
                            t.settlement.editor.workTime.metrics.overtime100
                          }
                          hours={workTimePreview.overtime100Hours}
                          colors={palette.overtime100}
                        />
                        <WorkTimeMetric
                          testId="night-hours"
                          label={t.settlement.editor.workTime.metrics.night}
                          hours={workTimePreview.nightAllowanceHours}
                          colors={palette.nightHours}
                        />
                      </Box>
                      <Box
                        sx={{
                          alignItems: 'center',
                          bgcolor: interpretation.colors.background,
                          color: interpretation.colors.text,
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: 0.75,
                          px: 1.5,
                          py: 1,
                        }}
                      >
                        <Typography variant="caption" sx={{ fontWeight: 700 }}>
                          {t.settlement.editor.workTime.interpretationLabel}:
                        </Typography>
                        <Typography variant="body2" sx={{ fontWeight: 800 }}>
                          {interpretation.label}
                        </Typography>
                      </Box>
                    </Box>
                  ) : value.kind === 'manual' &&
                    !actualStartTime &&
                    !actualEndTime ? (
                    <WorkTimeMetric
                      testId="worked-hours"
                      label={t.settlement.editor.workTime.metrics.worked}
                      hours={actualTotal}
                      colors={palette.worked}
                    />
                  ) : null}
                  {validationError ? (
                    <Alert severity="error">
                      {validationMessage(validationError, t)}
                    </Alert>
                  ) : null}
                </Stack>
              </>
            ) : (
              <>
                {multiDayAbsence ? (
                  <Alert severity="info">
                    {t.settlement.editor.multiDayAbsenceReadOnly}
                  </Alert>
                ) : confirmedImportedL4 ? (
                  <Alert severity="info">
                    {t.settlement.editor.confirmedL4ReadOnly}
                  </Alert>
                ) : (
                  <TextField
                    select
                    autoFocus
                    label={t.settlement.editor.absenceType}
                    value={absenceCode}
                    onChange={(event) =>
                      setAbsenceCode(event.target.value as AbsenceCode)
                    }
                    slotProps={{
                      select: {
                        MenuProps: ABSENCE_SELECT_MENU_PROPS,
                        renderValue: (selected) => {
                          const code = selected as AbsenceCode;
                          return (
                            <AbsenceOptionContent
                              code={code}
                              description={t.absences.typeDescriptions[code]}
                            />
                          );
                        },
                      },
                    }}
                  >
                    {ABSENCE_CODES.map((code) => (
                      <AbsenceMenuItem
                        key={code}
                        value={code}
                        code={code}
                        description={t.absences.typeDescriptions[code]}
                      />
                    ))}
                  </TextField>
                )}
                {absenceCode === 'L4' &&
                !confirmedImportedL4 &&
                !multiDayAbsence ? (
                  <Alert severity="warning">
                    {t.settlement.editor.manualL4Notice}
                  </Alert>
                ) : null}
                {replacementRequired &&
                !confirmedImportedL4 &&
                !multiDayAbsence ? (
                  <FormControlLabel
                    control={
                      <Checkbox
                        checked={replacementConfirmed}
                        onChange={(_, value) => setReplacementConfirmed(value)}
                      />
                    }
                    label={
                      hasImportedAttendance
                        ? t.settlement.editor.confirmBalanceAbsenceReplacement
                        : t.settlement.editor.confirmReplacement
                    }
                  />
                ) : null}
              </>
            )}

            <TextField
              label={t.settlement.editor.note}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              multiline
              minRows={1}
              maxRows={3}
              helperText={t.settlement.editor.noteHelper}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          {tab === 'hours' &&
          (value.kind === 'manual' || value.kind === 'imported-override') ? (
            <Button
              color="error"
              onClick={() => void clearValue()}
              disabled={isSubmitting}
              sx={{ mr: 'auto' }}
            >
              {t.settlement.editor.clear}
            </Button>
          ) : null}
          <Button onClick={onClose} disabled={isSubmitting}>
            {t.settlement.editor.cancel}
          </Button>
          <Button
            type="submit"
            variant="contained"
            disabled={
              isSubmitting ||
              (tab === 'hours' &&
                ((!inferredActual && !scheduleOnly) ||
                  (isNormativeWorkingDay && !plannedShift) ||
                  multiDayAbsence ||
                  confirmedImportedL4 ||
                  (hasGoverningAbsence && !replacementConfirmed))) ||
              (tab === 'absence' &&
                (multiDayAbsence ||
                  confirmedImportedL4 ||
                  (replacementRequired && !replacementConfirmed)))
            }
            startIcon={
              isSubmitting ? (
                <CircularProgress size={16} color="inherit" />
              ) : null
            }
          >
            {t.settlement.editor.save}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

function validationMessage(
  code: DailyHoursValidationError,
  t: ReturnType<typeof useTranslations>,
): string {
  if (code === 'negative') return t.settlement.editor.validation.negative;
  if (code === 'above-maximum')
    return t.settlement.editor.validation.aboveMaximum;
  return t.settlement.editor.validation.notNumber;
}

function serviceErrorMessage(
  error: unknown,
  operation: 'save' | 'clear',
  t: ReturnType<typeof useTranslations>,
): string {
  const code = error instanceof DailyValueServiceError ? error.code : undefined;
  return serviceCodeMessage(code, operation, t);
}

function serviceCodeMessage(
  code: DailyValueServiceErrorCode | undefined,
  operation: 'save' | 'clear',
  t: ReturnType<typeof useTranslations>,
): string {
  if (code === 'authentication-required')
    return t.settlement.editor.errors.authentication;
  if (code === 'firebase-unavailable')
    return t.settlement.editor.errors.firebase;
  return operation === 'save'
    ? t.settlement.editor.errors.save
    : t.settlement.editor.errors.clear;
}

function WorkTimeMetric({
  testId,
  label,
  hours,
  colors,
}: {
  testId: string;
  label: string;
  hours: number;
  colors: CalendarAppearanceColors;
}) {
  return (
    <Box
      data-testid={testId}
      sx={{
        bgcolor: colors.background,
        borderRadius: 1.5,
        color: colors.text,
        minWidth: 0,
        px: 1.25,
        py: 1,
      }}
    >
      <Typography
        variant="caption"
        color="inherit"
        sx={{ display: 'block', lineHeight: 1.2 }}
      >
        {label}
      </Typography>
      <Typography
        variant="h6"
        color="inherit"
        sx={{ fontWeight: 800, lineHeight: 1.25 }}
      >
        {formatHours(hours)} h
      </Typography>
    </Box>
  );
}

function formatHours(hours: number): string {
  return hours.toLocaleString('pl-PL');
}

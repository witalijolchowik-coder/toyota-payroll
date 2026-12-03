import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';

import { SettlementGrid } from './SettlementGrid';
import { createCalendarDays } from './monthUtils';
import { resolveSettlementDepartments } from '../../services/settlementService';
import { generateEmployeeMonthlySchedule } from '../../utils/schedule';
import { calculateEmployeeMonthlyDraft } from '../../utils/payroll';
import { DEFAULT_CALENDAR_APPEARANCE } from '../../utils/calendarAppearance';
import { october2026Schedule } from '../../utils/schedule/october2026.test-support';
import { buildSettlementExportPackageForMonth } from './settlementExportBuilder';
import * as XLSX from 'xlsx';
import {
  balanceDaily,
  balanceFacts,
} from '../../utils/attendance/balanceFixtures.test-support';
import type {
  DailyValue,
  Department,
  Employee,
  EmployeeAssignment,
  ScheduleCorrection,
  Absence,
} from '../../types/firestore';

const metadata = {
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  createdBy: 'test',
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedBy: 'test',
};

const employee: Employee = {
  id: 'employee-1',
  tetaNumber: 'TETA-1001',
  firstName: 'Jan',
  lastName: 'Kowalski',
  pesel: null,
  passportNumber: null,
  foreignDocumentNumber: null,
  isActive: true,
  departmentId: 'montaz-toyota',
  shiftAssignment: 'RED',
  employmentStartDate: new Date('2026-06-01T00:00:00.000Z'),
  employmentEndDate: null,
  contracts: [
    {
      id: 'contract-1',
      employeeId: 'employee-1',
      tetaNumber: 'TETA-1001',
      sequenceId: 'sequence-1',
      startDate: '2026-06-01',
      endDate: null,
      status: 'ACTIVE',
      note: null,
      ...metadata,
    },
  ],
  ...metadata,
};

const department: Department = {
  id: 'montaz-toyota',
  name: 'Montaż Toyota',
  shiftMode: 'THREE_SHIFT',
  active: true,
  ...metadata,
};

describe('SettlementGrid', () => {
  it('colors saved hours by the effective shift and passes the unchanged plan to the editor', () => {
    const brigadeDepartment = {
      ...department,
      brigadeSchedulingFrom: '2026-11-01',
    };
    const shifts = [
      ['2026-11-02', 'FIRST', '06:00', '14:00', 8, 'firstShift'],
      ['2026-11-03', 'SECOND', '14:00', '22:00', 8, 'secondShift'],
      ['2026-11-04', 'NIGHT', '22:00', '06:00', 8, 'nightShift'],
      ['2026-11-05', 'FIRST', '06:00', '18:00', 12, 'firstShift'],
      ['2026-11-06', 'NIGHT', '18:00', '06:00', 12, 'nightShift'],
    ] as const;
    const onEditCell = vi.fn();
    const records: DailyValue[] = shifts.map(
      ([date, shift, start, end, hours]) => ({
        ...metadata,
        id: date,
        monthId: '2026-11',
        employeeId: employee.id,
        tetaNumber: employee.tetaNumber,
        date,
        hours,
        source: shift === 'SECOND' ? 'attendance_import' : 'manual',
        importId: shift === 'SECOND' ? 'balance-import' : null,
        note: null,
        manualOverride:
          shift === 'SECOND'
            ? {
                hours,
                note: null,
                actorUid: 'test',
                updatedAt: metadata.updatedAt,
              }
            : null,
        workTimeCorrection: {
          plannedShift: shift,
          plannedStartTime: start,
          plannedEndTime: end,
          actualStartTime: start,
          actualEndTime: end,
          classificationOverride: null,
        },
      }),
    );
    render(
      <SettlementGrid
        employees={[employee]}
        departments={[brigadeDepartment]}
        days={createCalendarDays('2026-11', {
          today: new Date('2026-12-03'),
        }).slice(1, 6)}
        dailyValues={records}
        brigadeScheduleDays={shifts.map(([date, shift, start, end, hours]) => ({
          id: date,
          departmentId: department.id,
          brigade: 'RED',
          employeeId: null,
          date,
          kind: shift === 'NIGHT' ? 'NIGHT' : 'DAY',
          startTime: start,
          endTime: end,
          plannedHours: hours,
          status: 'ACTIVE',
          note: null,
        }))}
        onEditCell={onEditCell}
      />,
    );
    for (const [date, shift, start, end, hours, appearance] of shifts) {
      const cell = screen.getByRole('button', {
        name: `Edytuj dzień: Kowalski Jan, ${date}`,
      });
      expect(within(cell).getByText(`${hours} h`).parentElement).toHaveStyle({
        color: DEFAULT_CALENDAR_APPEARANCE[appearance].text,
        textDecoration: 'underline',
      });
      fireEvent.click(cell);
      expect(onEditCell).toHaveBeenLastCalledWith(
        employee,
        expect.objectContaining({ isoDate: date }),
        expect.objectContaining({ hours }),
        false,
        expect.objectContaining({
          shift,
          plannedStartTime: start,
          plannedEndTime: end,
          hours,
        }),
      );
    }
  });

  it('shows the scoped Smusz split on November 5 and ordinary L4 on both days for another employee', () => {
    const smusz = {
      ...employee,
      id: 'smusz',
      tetaNumber: 'WT-07832532',
      firstName: 'Kacper',
      lastName: 'Smusz',
    };
    const l4: Absence = {
      ...metadata,
      id: 'confirmed-l4',
      employeeId: smusz.id,
      tetaNumber: smusz.tetaNumber,
      monthId: '2026-11',
      startDate: '2026-11-05',
      endDate: '2026-11-06',
      absenceCode: 'L4',
      status: 'ACTIVE',
      source: 'absence_import',
      importId: 'l4-import',
      hoursPerDay: null,
      note: null,
    };
    render(
      <SettlementGrid
        employees={[smusz, employee]}
        departments={[department]}
        days={createCalendarDays('2026-11', {
          today: new Date('2026-12-03'),
        }).slice(4, 6)}
        dailyValues={[]}
        absences={[
          l4,
          {
            ...l4,
            id: 'other-l4',
            employeeId: employee.id,
            tetaNumber: employee.tetaNumber,
          },
        ]}
        displayMode="hours"
      />,
    );
    const cells = (name: string) =>
      within(screen.getByText(name).closest('tr')!)
        .getAllByRole('cell')
        .slice(1)
        .map((cell) => cell.textContent);
    expect(cells('Kacper Smusz')).toEqual(['5,5 h + NI 2,5 h', 'L4']);
    expect(cells('Jan Kowalski')).toEqual(['L4', 'L4']);
  });
  it('uses the same compact row sizing and daily cell structure for a colorless individual schedule', () => {
    const individual = {
      ...employee,
      id: 'individual',
      tetaNumber: 'TETA-1002',
      firstName: 'Anna',
      lastName: 'Nowak',
      departmentId: 'utrzymanie-ruchu',
      shiftAssignment: null,
    };
    const maintenance: Department = {
      ...department,
      id: 'utrzymanie-ruchu',
      name: 'Utrzymanie Ruchu',
      individualSchedulingOnly: true,
      brigadeSchedulingFrom: '2026-10-01',
    };
    render(
      <SettlementGrid
        employees={[employee, individual]}
        departments={[department, maintenance]}
        days={createCalendarDays('2026-10', {
          today: new Date('2026-11-04'),
        }).slice(0, 1)}
        dailyValues={[]}
        brigadeScheduleDays={october2026Schedule(null, individual.id)}
        displayMode="hours"
      />,
    );
    const ordinaryRow = screen.getByText('Jan Kowalski').closest('tr')!;
    const individualRow = screen.getByText('Anna Nowak').closest('tr')!;
    const ordinaryDay = within(ordinaryRow).getAllByRole('cell')[1]!;
    const individualDay = within(individualRow).getAllByRole('cell')[1]!;
    expect(ordinaryDay).toHaveTextContent(/^8 h$/);
    expect(individualDay).toHaveTextContent(/^8 h$/);
    const layout = (node: Element): unknown => {
      const style = getComputedStyle(node);
      return [
        node.tagName,
        style.display,
        style.height,
        style.minHeight,
        style.paddingTop,
        style.paddingBottom,
        style.lineHeight,
        [...node.children].map(layout),
      ];
    };
    // jsdom does not lay out pixels; compare the row/cell sizing styles and
    // every daily-cell wrapper, so a second plan line fails this test.
    expect(getComputedStyle(individualRow).height).toBe(
      getComputedStyle(ordinaryRow).height,
    );
    expect(getComputedStyle(individualRow).minHeight).toBe(
      getComputedStyle(ordinaryRow).minHeight,
    );
    expect(layout(individualDay)).toEqual(layout(ordinaryDay));
    expect(
      within(individualRow).queryByText(/Plan indywidualny|^Plan:/),
    ).not.toBeInTheDocument();
  });
  it('uses a noncanonical individual-only department from the monthly loader in the grid, nominal and export', () => {
    const maintenance: Department = {
      ...department,
      id: 'utrzymanie-ruchu',
      name: 'Utrzymanie Ruchu',
      shiftMode: 'UNKNOWN',
      brigadeSchedulingFrom: '2026-10-01',
      individualSchedulingOnly: true,
    };
    const departments = resolveSettlementDepartments([
      maintenance,
      { ...department, id: 'legacy-custom' },
    ]);
    expect(departments.some((d) => d.id === 'legacy-custom')).toBe(false);
    const worker = {
      ...employee,
      departmentId: maintenance.id,
      shiftAssignment: null,
    };
    const assignments: EmployeeAssignment[] = [
      {
        ...metadata,
        id: 'individual-assignment',
        employeeId: worker.id,
        tetaNumber: worker.tetaNumber,
        departmentId: maintenance.id,
        shiftAssignment: null,
        validFrom: '2026-10-01',
        validTo: null,
        status: 'ACTIVE',
        note: null,
      },
    ];
    const days = createCalendarDays('2026-10', {
      today: new Date('2026-11-04'),
    });
    const brigadeScheduleDays = october2026Schedule(null, worker.id);
    const props = {
      employees: [worker],
      departments,
      employeeAssignments: assignments,
      days,
      dailyValues: [],
      brigadeScheduleDays,
    };
    const view = render(<SettlementGrid {...props} displayMode="shifts" />);
    const cells = () =>
      within(screen.getByText('Jan Kowalski').closest('tr')!)
        .getAllByRole('cell')
        .slice(1);
    expect(cells().map((c) => c.textContent)).toEqual(
      'II II DW N I I I I I DW N I I I I I DW N I I I I I DW N WR WR WN WR WR N12'.split(
        ' ',
      ),
    );
    view.rerender(<SettlementGrid {...props} displayMode="hours" />);
    expect(cells()[0]).toHaveTextContent(/^8 h$/);
    expect(cells()[1]).toHaveTextContent(/^8 h$/);
    expect(cells()[30]).toHaveTextContent(/^12 h$/);
    expect(
      screen.queryByText(/Plan indywidualny|Brak grupy · plan|^Plan:/),
    ).not.toBeInTheDocument();
    const plannedSchedule = generateEmployeeMonthlySchedule({
      employee: worker,
      days,
      departments,
      options: { assignments, brigadeScheduleDays },
    });
    const calculate = (schedule: typeof plannedSchedule) =>
      calculateEmployeeMonthlyDraft({
        monthId: '2026-10',
        employee: worker,
        dailyValues: [],
        absences: [],
        adjustments: [],
        payrollSettings: [],
        plannedSchedule: schedule,
      });
    const draft = calculate(plannedSchedule);
    expect(draft.totals.nominalHours).toBe(148);
    const exportRows = (schedule: typeof plannedSchedule) => {
      const workbook = XLSX.read(
        buildSettlementExportPackageForMonth({
          monthId: '2026-10',
          employees: [worker],
          departments,
          days,
          dailyValues: [],
          drafts: [calculate(schedule)],
          reviewStates: [],
          publicHolidays: new Set(),
          plannedSchedulesByEmployeeId: new Map([[worker.id, schedule]]),
        }).toyota.workbook,
        { type: 'array' },
      );
      return XLSX.utils
        .sheet_to_json<(string | number)[]>(workbook.Sheets['Plan brygad']!, {
          header: 1,
        })
        .slice(1);
    };
    const rows = exportRows(plannedSchedule);
    expect(rows).toHaveLength(31);
    expect(rows[27]?.slice(2)).toEqual(['WN', 0]);
    expect(rows[30]?.slice(2)).toEqual(['N12', 12]);
    expect(rows.reduce((sum, row) => sum + Number(row[3]), 0)).toBe(148);
    const correction = {
      ...dayOffCorrection(),
      id: 'october-day-off',
      monthId: '2026-10',
      date: '2026-10-01',
    };
    const corrected = generateEmployeeMonthlySchedule({
      employee: worker,
      days,
      departments,
      options: { assignments, brigadeScheduleDays, corrections: [correction] },
    });
    view.rerender(
      <SettlementGrid
        {...props}
        displayMode="hours"
        scheduleCorrections={[correction]}
      />,
    );
    expect(cells()[0]).toHaveTextContent('0 h');
    expect(cells()[1]).toHaveTextContent('8 h');
    expect(calculate(corrected).totals.nominalHours).toBe(140);
    expect(
      exportRows(corrected).reduce((sum, row) => sum + Number(row[3]), 0),
    ).toBe(140);
  });
  it('shows DW and N for ordinary non-working weekend days in shifts mode', () => {
    render(
      <SettlementGrid
        employees={[employee]}
        departments={[department]}
        dailyValues={[]}
        days={createCalendarDays('2026-10', {
          today: new Date('2026-11-01'),
        }).filter((d) => ['2026-10-03', '2026-10-04'].includes(d.isoDate))}
        displayMode="shifts"
      />,
    );
    const cells = within(
      screen.getByText('Jan Kowalski').closest('tr')!,
    ).getAllByRole('cell');
    expect(cells[1]).toHaveTextContent(/^DW$/);
    expect(cells[2]).toHaveTextContent(/^N$/);
  });
  it('displays an explicit twelve-hour weekend brigade plan and a weekday day off', () => {
    const brigadeDepartment = {
      ...department,
      brigadeSchedulingFrom: '2026-10-01',
    };
    const days = createCalendarDays('2026-10', {
      today: new Date('2026-11-01'),
    }).filter((d) => ['2026-10-03', '2026-10-05'].includes(d.isoDate));
    const brigadeScheduleDays = [
      {
        id: 'weekend',
        departmentId: department.id,
        brigade: 'RED' as const,
        employeeId: null,
        date: '2026-10-03',
        kind: 'NIGHT' as const,
        startTime: '18:00',
        endTime: '06:00',
        plannedHours: 12,
        status: 'ACTIVE' as const,
        note: null,
      },
      {
        id: 'weekday',
        departmentId: department.id,
        brigade: 'RED' as const,
        employeeId: null,
        date: '2026-10-05',
        kind: 'DAY_OFF' as const,
        startTime: null,
        endTime: null,
        plannedHours: 0,
        status: 'ACTIVE' as const,
        note: null,
      },
    ];
    const props = {
      employees: [employee],
      departments: [brigadeDepartment],
      dailyValues: [],
      days,
      brigadeScheduleDays,
    };
    const { rerender } = render(<SettlementGrid {...props} />);
    const cells = () =>
      within(screen.getByText('Jan Kowalski').closest('tr')!).getAllByRole(
        'cell',
      );
    expect(cells()[1]).toHaveTextContent('12 h');
    expect(cells()[2]).toHaveTextContent('0 h');
    rerender(<SettlementGrid {...props} displayMode="shifts" />);
    expect(cells()[1]).toHaveTextContent('N12');
    expect(cells()[2]).toHaveTextContent('W');
  });
  it('shows the manual absence instead of Balance work and restores raw work after cancellation', () => {
    const attendance = balanceDaily(
      '2026-09-10',
      balanceFacts({
        credited_hours: 10,
        extra_hours: 2,
        actual_end_time: '16:00',
        presence_hours: 10,
      }),
    );
    const absence: Absence = {
      id: 'manual-uw',
      employeeId: employee.id,
      tetaNumber: employee.tetaNumber,
      monthId: '2026-09',
      absenceCode: 'UW',
      startDate: attendance.date,
      endDate: attendance.date,
      hoursPerDay: null,
      source: 'manual',
      importId: null,
      status: 'ACTIVE',
      note: null,
      ...metadata,
    };
    const props = {
      employees: [employee],
      departments: [department],
      dailyValues: [attendance],
      days: createCalendarDays('2026-09', {
        today: new Date('2026-10-01'),
      }).filter((day) => day.isoDate === attendance.date),
    };
    const { rerender } = render(
      <SettlementGrid {...props} absences={[absence]} />,
    );
    const cell = () =>
      within(screen.getByText('Jan Kowalski').closest('tr')!).getAllByRole(
        'cell',
      )[1]!;
    expect(cell()).toHaveTextContent('UW');
    expect(cell()).not.toHaveTextContent('10 h');
    expect(cell()).not.toHaveTextContent('+2');
    rerender(
      <SettlementGrid
        {...props}
        absences={[{ ...absence, status: 'CANCELLED' }]}
      />,
    );
    expect(cell()).not.toHaveTextContent('UW');
    expect(cell()).toHaveTextContent('10 h');
    expect(attendance.balanceSourceFacts?.credited_hours).toBe(10);
  });
  it('shows L4 only inside employment and hides raw Balance work after termination', () => {
    const target: Employee = {
      ...employee,
      isActive: false,
      contracts: [
        {
          ...employee.contracts![0]!,
          startDate: '2026-09-01',
          endDate: '2026-09-16',
        },
      ],
      employmentEndEvents: [
        {
          id: 'end-1',
          employeeId: employee.id,
          tetaNumber: employee.tetaNumber,
          sequenceId: 'sequence-1',
          endDate: '2026-09-16',
          status: 'ACTIVE',
          reason: null,
          ...metadata,
        },
      ],
    };
    const source: Absence = {
      id: 'source-l4',
      employeeId: employee.id,
      tetaNumber: employee.tetaNumber,
      monthId: '2026-09',
      absenceCode: 'L4',
      startDate: '2026-09-15',
      endDate: '2026-09-20',
      hoursPerDay: null,
      source: 'absence_import',
      importId: 'zus-import',
      status: 'ACTIVE',
      note: null,
      ...metadata,
    };
    const attendance: DailyValue = {
      id: 'source-work',
      employeeId: employee.id,
      tetaNumber: employee.tetaNumber,
      monthId: '2026-09',
      date: '2026-09-17',
      hours: 10,
      source: 'attendance_import',
      importId: 'balance-import',
      manualOverride: null,
      note: null,
      ...metadata,
    };
    render(
      <SettlementGrid
        employees={[target]}
        departments={[department]}
        days={createCalendarDays('2026-09', {
          today: new Date('2026-10-01'),
        }).filter((d) => ['2026-09-15', '2026-09-17'].includes(d.isoDate))}
        dailyValues={[attendance]}
        absences={[source]}
      />,
    );
    const row = screen.getByText('Jan Kowalski').closest('tr')!;
    const cells = within(row).getAllByRole('cell');
    expect(cells[1]).toHaveTextContent('L4');
    expect(cells[2]).not.toHaveTextContent('L4');
    expect(cells[2]).not.toHaveTextContent('10 h');
    expect(source.endDate).toBe('2026-09-20');
    expect(attendance.hours).toBe(10);
  });
  it('shows compact employee context without a separate TETA column', () => {
    render(
      <SettlementGrid
        employees={[employee]}
        departments={[department]}
        days={createCalendarDays('2026-06')}
        dailyValues={[]}
      />,
    );

    expect(screen.getByText('Jan Kowalski')).toBeInTheDocument();
    expect(screen.getByText('Montaż Toyota')).toBeInTheDocument();
    expect(screen.getByText('Zmiana Red')).toBeInTheDocument();
    expect(screen.queryByText('TETA-1001')).not.toBeInTheDocument();
    expect(
      screen.getByTestId('settlement-department-group-montaz-toyota'),
    ).toHaveTextContent('1');
  });

  it.each([
    ['RED', 'Zmiana Red'],
    ['YELLOW', 'Zmiana Yellow'],
    ['ORANGE', 'Zmiana Orange'],
  ] as const)(
    'shows the dated %s shift instead of the conflicting master group',
    (color, label) => {
      const blueMaster = { ...employee, shiftAssignment: 'BLUE' as const };
      render(
        <SettlementGrid
          employees={[blueMaster]}
          departments={[department]}
          employeeAssignments={[
            assignment(blueMaster, color, '2026-07-01', null),
          ]}
          days={createCalendarDays('2026-07')}
          dailyValues={[]}
        />,
      );

      expect(screen.getByText(label)).toBeInTheDocument();
      expect(screen.queryByText(/^Brygada /)).not.toBeInTheDocument();
      expect(screen.queryByText('Zmiana Blue')).not.toBeInTheDocument();
    },
  );

  it('shows the visible First-shift fallback when the dated group is missing', () => {
    const blueMaster = { ...employee, shiftAssignment: 'BLUE' as const };
    render(
      <SettlementGrid
        employees={[blueMaster]}
        departments={[department]}
        employeeAssignments={[assignment(blueMaster, null, '2026-07-01', null)]}
        days={createCalendarDays('2026-07')}
        dailyValues={[]}
      />,
    );

    expect(
      screen.getByText('Brak grupy · plan: pierwsza zmiana'),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(
        'Brak grupy zmianowej w obowiązującym przypisaniu. Plan automatyczny używa pierwszej zmiany.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Zmiana Blue')).not.toBeInTheDocument();
  });

  it('does not show one static group when the assignment changes in the month', () => {
    render(
      <SettlementGrid
        employees={[employee]}
        departments={[department]}
        employeeAssignments={[
          assignment(employee, 'RED', '2026-07-01', '2026-07-19'),
          assignment(employee, 'BLUE', '2026-07-20', null),
        ]}
        days={createCalendarDays('2026-07')}
        dailyValues={[]}
      />,
    );

    expect(screen.getByText('Zmiana zmienna')).toBeInTheDocument();
  });

  it('collapses and expands a department group without changing its count', () => {
    const secondEmployee: Employee = {
      ...employee,
      id: 'employee-2',
      tetaNumber: 'TETA-1002',
      firstName: 'Anna',
      lastName: 'Nowak',
    };
    render(
      <SettlementGrid
        employees={[employee, secondEmployee]}
        departments={[department]}
        days={createCalendarDays('2026-06')}
        dailyValues={[]}
      />,
    );

    const toggle = screen.getByRole('button', {
      name: 'Zwiń dział: Montaż Toyota',
    });
    expect(
      screen.getByTestId('settlement-department-group-montaz-toyota'),
    ).toHaveTextContent('2');
    expect(screen.getByText('Jan Kowalski')).toBeInTheDocument();
    expect(screen.getByText('Anna Nowak')).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(screen.queryByText('Jan Kowalski')).not.toBeInTheDocument();
    expect(screen.queryByText('Anna Nowak')).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Rozwiń dział: Montaż Toyota' }),
    );
    expect(screen.getByText('Jan Kowalski')).toBeInTheDocument();
    expect(screen.getByText('Anna Nowak')).toBeInTheDocument();
  });

  it('opens the personal calendar from the employee name and the day editor from a cell', () => {
    const openCalendar = vi.fn();
    const editDay = vi.fn();
    render(
      <SettlementGrid
        employees={[employee]}
        departments={[department]}
        days={createCalendarDays('2026-06')}
        dailyValues={[]}
        onOpenEmployeeCalendar={openCalendar}
        onEditCell={editDay}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Otwórz kalendarz pracownika: Jan Kowalski',
      }),
    );
    expect(openCalendar).toHaveBeenCalledWith(employee);

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Edytuj dzień: Kowalski Jan, 2026-06-01',
      }),
    );
    expect(editDay).toHaveBeenCalledTimes(1);
  });

  it('visibly marks a day-level manual schedule correction', () => {
    const scheduleCorrection: ScheduleCorrection = {
      id: 'employee-1_2026-06-03',
      monthId: '2026-06',
      employeeId: employee.id,
      tetaNumber: employee.tetaNumber,
      date: '2026-06-03',
      kind: 'NIGHT_SHIFT',
      plannedShift: 'NIGHT',
      plannedHours: 8,
      note: null,
      status: 'ACTIVE',
      ...metadata,
    };
    render(
      <SettlementGrid
        employees={[employee]}
        departments={[department]}
        days={createCalendarDays('2026-06')}
        dailyValues={[]}
        scheduleCorrections={[scheduleCorrection]}
      />,
    );

    expect(
      screen.getByLabelText(
        'Ręczna korekta planu miesięcznego. Nie zmienia rzeczywistych godzin pracy.',
      ),
    ).toBeInTheDocument();
  });

  it('shows an active DAY_OFF correction as 0 h in hours mode', () => {
    render(
      <SettlementGrid
        employees={[employee]}
        departments={[department]}
        days={createCalendarDays('2026-08')}
        dailyValues={[]}
        scheduleCorrections={[dayOffCorrection()]}
        displayMode="hours"
        onEditCell={vi.fn()}
      />,
    );

    const dayCell = screen.getByRole('button', {
      name: 'Edytuj dzień: Kowalski Jan, 2026-08-07',
    });
    expect(within(dayCell).getByText('0 h')).toBeInTheDocument();
    expect(within(dayCell).queryByText('8 h')).not.toBeInTheDocument();
  });

  it('shows an active DAY_OFF correction as a described day off in shifts mode', async () => {
    render(
      <SettlementGrid
        employees={[employee]}
        departments={[department]}
        days={createCalendarDays('2026-08')}
        dailyValues={[]}
        scheduleCorrections={[dayOffCorrection()]}
        displayMode="shifts"
        onEditCell={vi.fn()}
      />,
    );

    const dayCell = screen.getByRole('button', {
      name: 'Edytuj dzień: Kowalski Jan, 2026-08-07',
    });
    expect(within(dayCell).getByText('W')).toBeInTheDocument();
    expect(
      within(dayCell).getByLabelText(
        'Ręczna korekta planu miesięcznego. Nie zmienia rzeczywistych godzin pracy.',
      ),
    ).toBeInTheDocument();
    fireEvent.mouseOver(dayCell);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Wolne za święto',
    );
  });

  it('keeps day cells read-only in a settled month', () => {
    render(
      <SettlementGrid
        employees={[employee]}
        departments={[department]}
        days={createCalendarDays('2026-06')}
        dailyValues={[]}
        isSettled
        onEditCell={vi.fn()}
      />,
    );

    expect(
      screen.queryByRole('button', {
        name: 'Edytuj dzień: Kowalski Jan, 2026-06-01',
      }),
    ).not.toBeInTheDocument();
  });

  it('shows a readable overtime and night breakdown in hours mode', () => {
    const dailyValue: DailyValue = {
      id: 'employee-1_2026-06-01',
      monthId: '2026-06',
      employeeId: employee.id,
      tetaNumber: employee.tetaNumber,
      date: '2026-06-01',
      hours: 11,
      source: 'manual',
      importId: null,
      note: null,
      manualOverride: null,
      workTimeCorrection: {
        plannedShift: 'SECOND',
        plannedStartTime: '14:00',
        plannedEndTime: '22:00',
        actualStartTime: '13:00',
        actualEndTime: '00:00',
        classificationOverride: null,
      },
      ...metadata,
    };

    render(
      <SettlementGrid
        employees={[employee]}
        departments={[department]}
        days={createCalendarDays('2026-06')}
        dailyValues={[dailyValue]}
        displayMode="hours"
      />,
    );

    expect(screen.getByText('11 h')).toBeInTheDocument();
    expect(screen.getByText('11 h').parentElement).toHaveStyle({
      textDecoration: 'underline',
    });
    expect(screen.getByLabelText('Nadgodziny dzienne: 1 h')).toHaveTextContent(
      '+1h',
    );
    expect(screen.getByLabelText('Nadgodziny nocne: 2 h')).toHaveTextContent(
      '+2h',
    );
    expect(screen.queryByText('50%')).not.toBeInTheDocument();
    expect(screen.queryByText('100%')).not.toBeInTheDocument();
    expect(screen.queryByText('2 h · noc')).not.toBeInTheDocument();
    expect(screen.getByText('11 h').parentElement?.parentElement).toHaveStyle({
      gridTemplateRows: '1.1rem 0.85rem',
    });
  });

  it('uses a sticky date header, sticky employee column and compact internal overflow', () => {
    render(
      <SettlementGrid
        employees={[employee]}
        departments={[department]}
        days={createCalendarDays('2026-07')}
        dailyValues={[]}
      />,
    );

    const container = screen.getByTestId('settlement-calendar-scroll');
    expect(container).toHaveStyle({ maxHeight: 'calc(100vh - 92px)' });
    expect(screen.getByText('Nazwisko i imię').closest('th')).toHaveStyle({
      position: 'sticky',
      left: '0px',
      top: '0px',
    });
  });
});

function assignment(
  worker: Employee,
  shiftAssignment: EmployeeAssignment['shiftAssignment'],
  validFrom: EmployeeAssignment['validFrom'],
  validTo: EmployeeAssignment['validTo'],
): EmployeeAssignment {
  return {
    id: `${worker.id}-${validFrom}-${shiftAssignment ?? 'none'}`,
    employeeId: worker.id,
    tetaNumber: worker.tetaNumber,
    departmentId: worker.departmentId,
    shiftAssignment,
    validFrom,
    validTo,
    status: 'ACTIVE',
    note: null,
    ...metadata,
  };
}

function dayOffCorrection(): ScheduleCorrection {
  return {
    id: `${employee.id}_2026-08-07`,
    monthId: '2026-08',
    employeeId: employee.id,
    tetaNumber: employee.tetaNumber,
    date: '2026-08-07',
    kind: 'DAY_OFF',
    plannedShift: null,
    plannedHours: 0,
    note: 'Wolne za święto',
    status: 'ACTIVE',
    ...metadata,
  };
}

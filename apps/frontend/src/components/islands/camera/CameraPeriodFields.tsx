'use client';

import { DateInput, TimePicker } from '@mantine/dates';
import { parseNlDate } from './camera-utils';

interface CameraPeriodFieldsProps {
    startDate: string;
    startTime: string;
    endDate: string;
    endTime: string;
    onStartDateChange: (value: string) => void;
    onStartTimeChange: (value: string) => void;
    onEndDateChange: (value: string) => void;
    onEndTimeChange: (value: string) => void;
    errors: {
        start_date?: string;
        start_time?: string;
        end_date?: string;
        end_time?: string;
    };
    disabled?: boolean;
}

export function CameraPeriodFields({
    startDate,
    startTime,
    endDate,
    endTime,
    onStartDateChange,
    onStartTimeChange,
    onEndDateChange,
    onEndTimeChange,
    errors,
    disabled,
}: CameraPeriodFieldsProps) {
    const sameDay = Boolean(startDate && startDate === endDate);

    return (
        <>
            <DateInput
                label="Startdatum"
                required
                value={startDate || null}
                onChange={(val) => onStartDateChange(val ?? '')}
                valueFormat="DD-MM-YYYY"
                dateParser={parseNlDate}
                placeholder="dd-mm-jjjj"
                error={errors.start_date}
                disabled={disabled}
            />

            <TimePicker
                label="Starttijd (optioneel)"
                format="24h"
                clearable
                value={startTime}
                onChange={onStartTimeChange}
                error={errors.start_time}
                disabled={disabled}
            />

            <DateInput
                label="Einddatum"
                required
                value={endDate || null}
                onChange={(val) => onEndDateChange(val ?? '')}
                minDate={startDate || undefined}
                valueFormat="DD-MM-YYYY"
                dateParser={parseNlDate}
                placeholder="dd-mm-jjjj"
                error={errors.end_date}
                disabled={disabled}
            />

            <TimePicker
                label="Eindtijd (optioneel)"
                format="24h"
                clearable
                min={sameDay && startTime ? startTime : undefined}
                value={endTime}
                onChange={onEndTimeChange}
                error={errors.end_time}
                disabled={disabled}
            />
        </>
    );
}

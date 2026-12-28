'use client';

import React, { useState } from 'react';
import {
    Box,
    Input as MantineInput,
    Switch,
    Textarea as MantineTextarea,
    TextInput,
} from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { PhoneInput } from '@/shared/ui/PhoneInput';
import { parseNlDate } from '@/lib/utils/date-utils';

export function DateAndLabel({
    label,
    defaultValue,
    name,
}: {
    label: string;
    defaultValue: string;
    name: string;
}) {
    const [val, setVal] = useState(defaultValue);
    return (
        <DateInput
            label={label}
            name={name}
            value={val || null}
            onChange={(newVal) => setVal(newVal ?? '')}
            valueFormat="DD-MM-YYYY"
            dateParser={parseNlDate}
            placeholder="dd-mm-jjjj"
            autoComplete="off"
            clearable
        />
    );
}

export function PhoneAndLabel({
    label,
    defaultValue,
    name,
}: {
    label: string;
    defaultValue: string;
    name: string;
}) {
    const [val, setVal] = useState(defaultValue);
    return (
        <MantineInput.Wrapper label={label}>
            <Box mt={4}>
                <PhoneInput
                    name={name}
                    value={val}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) => setVal(e.target.value)}
                    autoComplete="off"
                />
            </Box>
        </MantineInput.Wrapper>
    );
}

export function Input({
    label,
    type,
    name,
    defaultValue,
    value,
    onChange,
    required,
    placeholder,
    disabled,
}: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) {
    return (
        <TextInput
            label={label}
            type={type}
            name={name}
            defaultValue={defaultValue as string | number | undefined}
            value={value as string | number | undefined}
            onChange={onChange}
            required={required}
            placeholder={placeholder}
            disabled={disabled}
        />
    );
}

export function Textarea({
    label,
    name,
    defaultValue,
    value,
    onChange,
    placeholder,
    disabled,
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string }) {
    return (
        <MantineTextarea
            label={label}
            name={name}
            defaultValue={defaultValue as string | undefined}
            value={value as string | undefined}
            onChange={onChange}
            placeholder={placeholder}
            disabled={disabled}
            minRows={3}
            autosize
        />
    );
}

export function FormBooleanSwitch({
    label,
    name,
    defaultChecked = false,
    disabled,
}: {
    label: string;
    name: string;
    defaultChecked?: boolean;
    disabled?: boolean;
}) {
    const [checked, setChecked] = useState(defaultChecked);
    return (
        <Box>
            <TextInput display="none" name={name} value={checked ? 'on' : 'off'} readOnly />
            <Switch
                label={label}
                checked={checked}
                onChange={(e) => setChecked(e.currentTarget.checked)}
                disabled={disabled}
            />
        </Box>
    );
}

'use client';

import { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import {
    Alert,
    Button,
    Checkbox,
    Group,
    Modal,
    NumberInput,
    Stack,
    Textarea,
    TextInput,
} from '@mantine/core';
import type { TripGroup, TripGroupType } from '@salvemundi/validations/schema/beheer-trip.zod';

interface ReisGroupFormModalProps {
    opened: boolean;
    groupType: TripGroupType;
    editingGroup: TripGroup | null;
    nextDisplayOrder: number;
    submitting: boolean;
    error: string | null;
    onClose: () => void;
    onSubmit: (values: {
        name: string;
        capacity: number;
        notes: string | null;
        is_locked: boolean;
        display_order: number;
    }) => void;
}

export default function ReisGroupFormModal({
    opened,
    groupType,
    editingGroup,
    nextDisplayOrder,
    submitting,
    error,
    onClose,
    onSubmit,
}: ReisGroupFormModalProps) {
    const typeLabel = groupType === 'room' ? 'kamer' : 'bus';
    const [name, setName] = useState('');
    const [capacity, setCapacity] = useState<number | string>(groupType === 'room' ? 6 : 9);
    const [notes, setNotes] = useState('');
    const [isLocked, setIsLocked] = useState(false);
    const [displayOrder, setDisplayOrder] = useState<number | string>(nextDisplayOrder);

    useEffect(() => {
        if (!opened) return;
        if (editingGroup) {
            setName(editingGroup.name);
            setCapacity(editingGroup.capacity);
            setNotes(editingGroup.notes ?? '');
            setIsLocked(editingGroup.is_locked);
            setDisplayOrder(editingGroup.display_order);
        } else {
            setName('');
            setCapacity(groupType === 'room' ? 6 : 9);
            setNotes('');
            setIsLocked(false);
            setDisplayOrder(nextDisplayOrder);
        }
    }, [opened, editingGroup, groupType, nextDisplayOrder]);

    const handleFormSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const parsedCapacity = Number(capacity);
        const parsedOrder = Number(displayOrder);
        onSubmit({
            name: name.trim(),
            capacity: Number.isFinite(parsedCapacity) ? parsedCapacity : 1,
            notes: notes.trim() ? notes.trim() : null,
            is_locked: isLocked,
            display_order: Number.isFinite(parsedOrder) ? parsedOrder : 0,
        });
    };

    return (
        <Modal
            opened={opened}
            onClose={onClose}
            title={editingGroup ? `${typeLabel === 'kamer' ? 'Kamer' : 'Bus'} bewerken` : `Nieuwe ${typeLabel} toevoegen`}
            centered
        >
            <Stack component="form" gap="md" onSubmit={handleFormSubmit}>
                {error && <Alert color="error">{error}</Alert>}

                <TextInput
                    label="Naam"
                    placeholder={groupType === 'room' ? 'Bijv. Kamer 101 (6p)' : 'Bijv. Bus 1 (9p)'}
                    required
                    value={name}
                    onChange={(e) => setName(e.currentTarget.value)}
                />

                <Group grow>
                    <NumberInput
                        label="Capaciteit"
                        min={1}
                        max={500}
                        allowDecimal={false}
                        required
                        value={capacity}
                        onChange={setCapacity}
                    />
                    <NumberInput
                        label="Volgorde"
                        min={0}
                        allowDecimal={false}
                        value={displayOrder}
                        onChange={setDisplayOrder}
                    />
                </Group>

                <Textarea
                    label="Notitie (optioneel)"
                    placeholder={
                        groupType === 'room'
                            ? 'Bijv. Commissiekamer, stille kamer, alleen vrouwen...'
                            : 'Bijv. Met aanhanger, vertrekt vanaf Fontys...'
                    }
                    minRows={2}
                    autosize
                    value={notes}
                    onChange={(e) => setNotes(e.currentTarget.value)}
                />

                <Checkbox
                    checked={isLocked}
                    onChange={(e) => setIsLocked(e.currentTarget.checked)}
                    label={`Op slot voor deelnemers (alleen commissie kan deze ${typeLabel} indelen)`}
                />

                <Group justify="flex-end" gap="sm" mt="xs">
                    <Button type="button" variant="default" onClick={onClose} disabled={submitting}>
                        Annuleren
                    </Button>
                    <Button
                        type="submit"
                        loading={submitting}
                        disabled={!name.trim()}
                        leftSection={<Save size={16} />}
                    >
                        {editingGroup ? 'Opslaan' : 'Toevoegen'}
                    </Button>
                </Group>
            </Stack>
        </Modal>
    );
}

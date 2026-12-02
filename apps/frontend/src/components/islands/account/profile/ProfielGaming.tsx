'use client';

import React from 'react';
import { Gamepad2, Lock, Pen, Save } from 'lucide-react';
import { ActionIcon, Box, Group, Paper, Stack, Text, TextInput, ThemeIcon } from '@mantine/core';
import { Tile, formatForBreak } from './ProfielUI';
import { UseFormRegister, UseFormHandleSubmit } from 'react-hook-form';
import { isMembershipActive } from '@/lib/leden/leden-utils';

interface ProfielGamingProps {
    user?: {
        minecraft_username?: string | null;
        membership_status?: string | null;
        membership_expiry?: string | null;
    };
    isEditingMinecraft?: boolean;
    setIsEditingMinecraft?: (val: boolean) => void;
    registerMinecraft: UseFormRegister<{ minecraft_username?: string | null }>;
    handleSubmitMinecraft: UseFormHandleSubmit<{ minecraft_username?: string | null }>;
    onSaveMinecraft?: (data: { minecraft_username?: string | null }) => void;
    isPending?: boolean;
}

export default function ProfielGaming({
    user = {},
    isEditingMinecraft = false,
    setIsEditingMinecraft = () => { },
    registerMinecraft,
    handleSubmitMinecraft,
    onSaveMinecraft = () => { },
    isPending = false
}: ProfielGamingProps) {
    // Mirrors the server-side check in member-profile.ts: only members with a valid membership can set a Minecraft name
    const canEditMinecraft = isMembershipActive(user);

    return (
        <Tile title="Social Gaming" icon={<Gamepad2 size={20} />}>
            <Stack gap={6}>
                <Group justify="space-between" align="center" pl={4} h={20}>
                    <Text size="xs" fw={900} tt="uppercase" c="brand">
                        Minecraft Username
                    </Text>
                    {!canEditMinecraft && (
                        <ThemeIcon size="sm" variant="light" color="brand" role="img" aria-label="Minecraft username vergrendeld">
                            <Lock size={12} strokeWidth={2.5} />
                        </ThemeIcon>
                    )}
                    {canEditMinecraft && !isEditingMinecraft && (
                        <ActionIcon
                            type="button"
                            size="sm"
                            onClick={() => setIsEditingMinecraft(true)}
                            aria-label="Minecraft username bewerken"
                        >
                            <Pen size={14} />
                        </ActionIcon>
                    )}
                </Group>

                <Paper p="md" withBorder mih={68}>
                    <Group gap="sm" wrap="nowrap" h="100%">
                        <Text span c="brand" lh={1}>
                            <Gamepad2 size={20} />
                        </Text>
                        {isEditingMinecraft && canEditMinecraft ? (
                            <Box
                                component="form"
                                onSubmit={(e) => {
                                    void handleSubmitMinecraft(onSaveMinecraft)(e);
                                }}
                                style={{ flex: 1, minWidth: 0 }}
                                autoComplete="off"
                            >
                                <Group gap="xs" wrap="nowrap">
                                    <TextInput
                                        {...registerMinecraft('minecraft_username')}
                                        placeholder="Username"
                                        autoComplete="off"
                                        style={{ flex: 1 }}
                                    />
                                    <ActionIcon
                                        type="submit"
                                        size="lg"
                                        loading={isPending}
                                        aria-label="Minecraft username opslaan"
                                    >
                                        <Save size={16} />
                                    </ActionIcon>
                                </Group>
                            </Box>
                        ) : (
                            <Text size="sm" fw={700} style={{ wordBreak: 'break-word', minWidth: 0, flex: 1 }}>
                                {formatForBreak(user.minecraft_username) || 'Niet ingesteld'}
                            </Text>
                        )}
                    </Group>
                </Paper>

                {!canEditMinecraft && (
                    <Text size="xs" c="dimmed" pl={4}>
                        Je hebt een geldig lidmaatschap nodig om je Minecraft-naam in te stellen.
                    </Text>
                )}
            </Stack>
        </Tile>
    );
}

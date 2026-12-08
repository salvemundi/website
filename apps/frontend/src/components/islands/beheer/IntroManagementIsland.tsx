'use client';

import { useState, useCallback } from 'react';
import type { IntroPlanningItem, IntroConfidant, IntroGalleryItem, IntroGroup, IntroGroupWithDetails } from '@salvemundi/validations/schema/intro.zod';
import {
    deleteIntroSignup,
    deleteIntroParentSignup,
    updateIntroSignup,
    updateIntroParentSignup,
    getIntroPlanning,
    upsertIntroPlanning,
    deleteIntroPlanning,
    getIntroConfidants,
    upsertIntroConfidant,
    deleteIntroConfidant,
    getIntroGallery,
    uploadIntroGalleryImage,
    updateIntroGalleryItem,
    reorderIntroGalleryItems,
    deleteIntroGalleryItem,
    getIntroGroupsForBeheer,
    createGroup,
    updateGroup,
    deleteGroup,
    addGroupLeader,
    removeGroupLeader
} from '@/server/actions/beheer/intro/beheer-intro-core.actions';
import { type IntroSignup as IntroSignupRow, type IntroParentSignup as IntroParentRow } from '@salvemundi/validations/schema/intro.zod';
import { Stack } from '@mantine/core';
import { useBeheerToast } from '@/hooks/use-beheer-toast';
import { downloadCSV } from '@/lib/utils/export';
import IntroSignupsTab from './intro/IntroSignupsTab';
import IntroParentsTab from './intro/IntroParentsTab';
import IntroPlanningTab from './intro/IntroPlanningTab';
import IntroConfidantsTab from './intro/IntroConfidantsTab';
import IntroGalleryTab from './intro/IntroGalleryTab';
import IntroGroupsTab from './intro/IntroGroupsTab';
import IntroFilters, { type TabType } from './intro/IntroFilters';

interface ApprovedOuder {
    user_id: string;
    first_name: string;
    last_name: string;
    email: string;
}

interface Props {
    initialSignups: IntroSignupRow[];
    initialParents: IntroParentRow[];
    initialPlanning: IntroPlanningItem[];
    initialConfidants: IntroConfidant[];
    initialGallery: IntroGalleryItem[];
    initialGroups: IntroGroupWithDetails[];
    initialApprovedOuders: ApprovedOuder[];
    initialIntroVisible: boolean;
    initialPlanningImage: string | null;
    initialInfoBooklet: string | null;
    initialStudentSignupsOpen: boolean;
    initialParentSignupsOpen: boolean;
}

export default function IntroManagementIsland({ initialSignups, initialParents, initialPlanning, initialConfidants, initialGallery, initialGroups, initialApprovedOuders, initialPlanningImage, initialInfoBooklet, initialStudentSignupsOpen, initialParentSignupsOpen }: Props) {

    const { showToast } = useBeheerToast();

    const [activeTab, setActiveTab] = useState<TabType>('signups');

    const [signups, setSignups] = useState(initialSignups);
    const [parents, setParents] = useState(initialParents);
    const [planning, setPlanning] = useState(initialPlanning);
    const [confidants, setConfidants] = useState(initialConfidants);
    const [gallery, setGallery] = useState(initialGallery);
    const [groups, setGroups] = useState(initialGroups);
    const [approvedOuders] = useState(initialApprovedOuders);

    const [savingPlanning, setSavingPlanning] = useState(false);
    const [savingConfidant, setSavingConfidant] = useState(false);
    const [uploadingGallery, setUploadingGallery] = useState(false);
    const [reorderingGallery, setReorderingGallery] = useState(false);
    const [savingGalleryId, setSavingGalleryId] = useState<number | null>(null);
    const [savingGroup, setSavingGroup] = useState(false);

    const [deletingSignupId, setDeletingSignupId] = useState<number | null>(null);
    const [deletingParentId, setDeletingParentId] = useState<number | null>(null);
    const [deletingPlanningId, setDeletingPlanningId] = useState<number | null>(null);
    const [deletingConfidantId, setDeletingConfidantId] = useState<number | null>(null);
    const [deletingGalleryId, setDeletingGalleryId] = useState<number | null>(null);
    const [deletingGroupId, setDeletingGroupId] = useState<number | null>(null);

    const reloadPlanning = useCallback(async () => setPlanning(await getIntroPlanning()), []);
    const reloadConfidants = useCallback(async () => setConfidants(await getIntroConfidants()), []);
    const reloadGallery = useCallback(async () => setGallery(await getIntroGallery()), []);
    const reloadGroups = useCallback(async () => setGroups(await getIntroGroupsForBeheer()), []);

    const handleDeleteSignup = async (id: number) => {
        if (!confirm('Weet je zeker dat je deze aanmelding wilt verwijderen?')) return;
        setDeletingSignupId(id);
        const res = await deleteIntroSignup(id);
        if (res.success) {
            setSignups(prev => prev.filter(s => s.id !== id));
            showToast('Aanmelding verwijderd', 'success');
        } else {
            showToast(res.error || 'Verwijderen mislukt', 'error');
        }
        setDeletingSignupId(null);
    };

    const handleDeleteParent = async (id: number) => {
        if (!confirm('Weet je zeker dat je deze aanmelding wilt verwijderen?')) return;
        setDeletingParentId(id);
        const res = await deleteIntroParentSignup(id);
        if (res.success) {
            setParents(prev => prev.filter(p => p.id !== id));
            showToast('Ouder aanmelding verwijderd', 'success');
        } else {
            showToast(res.error || 'Verwijderen mislukt', 'error');
        }
        setDeletingParentId(null);
    };

    const handleUpdateSignup = async (id: number, data: Partial<IntroSignupRow>) => {
        const res = await updateIntroSignup(id, data);
        if (res.success) {
            setSignups(prev => prev.map(s => s.id === id ? { ...s, ...data } : s));
            showToast('Bijgewerkt', 'success');
        } else {
            showToast(res.error || 'Bijwerken mislukt', 'error');
        }
    };

    const handleUpdateParentSignup = async (id: number, data: Partial<IntroParentRow>) => {
        const res = await updateIntroParentSignup(id, data);
        if (res.success) {
            setParents(prev => prev.map(p => p.id === id ? { ...p, ...data } : p));
            showToast('Bijgewerkt', 'success');
        } else {
            showToast(res.error || 'Bijwerken mislukt', 'error');
        }
    };

    const handleSavePlanning = async (item: Partial<IntroPlanningItem>): Promise<number | null> => {
        setSavingPlanning(true);
        const res = await upsertIntroPlanning(item);
        if (res.success) {
            await reloadPlanning();
            showToast('Planning item opgeslagen', 'success');
            setSavingPlanning(false);
            return res.data?.id ?? null;
        }
        showToast(res.error || 'Opslaan mislukt', 'error');
        setSavingPlanning(false);
        return null;
    };

    const handleDeletePlanning = async (id: number) => {
        if (!id || !confirm('Weet je zeker dat je dit planning item wilt verwijderen?')) return;
        setDeletingPlanningId(id);
        const res = await deleteIntroPlanning(id);
        if (res.success) {
            setPlanning(prev => prev.filter(p => p.id !== id));
            showToast('Planning item verwijderd', 'success');
        } else {
            showToast(res.error || 'Verwijderen mislukt', 'error');
        }
        setDeletingPlanningId(null);
    };

    const handleSaveConfidant = async (item: Partial<IntroConfidant>) => {
        setSavingConfidant(true);
        const res = await upsertIntroConfidant(item);
        if (res.success) {
            await reloadConfidants();
            showToast('Vertrouwenspersoon opgeslagen', 'success');
        } else {
            showToast(res.error || 'Opslaan mislukt', 'error');
        }
        setSavingConfidant(false);
    };

    const handleDeleteConfidant = async (id: number) => {
        if (!id || !confirm('Weet je zeker dat je deze vertrouwenspersoon wilt verwijderen?')) return;
        setDeletingConfidantId(id);
        const res = await deleteIntroConfidant(id);
        if (res.success) {
            setConfidants(prev => prev.filter(c => c.id !== id));
            showToast('Vertrouwenspersoon verwijderd', 'success');
        } else {
            showToast(res.error || 'Verwijderen mislukt', 'error');
        }
        setDeletingConfidantId(null);
    };

    const handleUploadGalleryImage = async (file: File, alt: string): Promise<boolean> => {
        setUploadingGallery(true);
        const formData = new FormData();
        formData.append('image', file);
        if (alt) formData.append('alt', alt);
        const res = await uploadIntroGalleryImage(formData);
        setUploadingGallery(false);
        if (res.success) {
            await reloadGallery();
            showToast('Sfeerfoto toegevoegd', 'success');
            return true;
        }
        showToast(res.error || 'Uploaden mislukt', 'error');
        return false;
    };

    const handleUpdateGalleryAlt = async (id: number, alt: string): Promise<boolean> => {
        setSavingGalleryId(id);
        const res = await updateIntroGalleryItem(id, { alt: alt || null });
        setSavingGalleryId(null);
        if (res.success) {
            setGallery(prev => prev.map(item => item.id === id ? { ...item, alt: alt || null } : item));
            showToast('Omschrijving opgeslagen', 'success');
            return true;
        }
        showToast(res.error || 'Opslaan mislukt', 'error');
        return false;
    };

    const handleReorderGallery = async (orderedIds: number[]) => {
        const previous = gallery;
        const itemMap = new Map(gallery.map(item => [item.id, item]));
        const optimistic = orderedIds
            .map((id, idx) => {
                const found = itemMap.get(id);
                return found ? { ...found, sort_order: idx } : null;
            })
            .filter((item): item is IntroGalleryItem => item !== null);
        setGallery(optimistic);
        setReorderingGallery(true);
        const res = await reorderIntroGalleryItems(orderedIds);
        setReorderingGallery(false);
        if (res.success) {
            showToast('Volgorde bijgewerkt', 'success');
        } else {
            setGallery(previous);
            showToast(res.error || 'Volgorde bijwerken mislukt', 'error');
        }
    };

    const handleDeleteGalleryItem = async (id: number) => {
        if (!id || !confirm('Weet je zeker dat je deze sfeerfoto wilt verwijderen?')) return;
        setDeletingGalleryId(id);
        const res = await deleteIntroGalleryItem(id);
        if (res.success) {
            setGallery(prev => prev.filter(item => item.id !== id));
            showToast('Sfeerfoto verwijderd', 'success');
        } else {
            showToast(res.error || 'Verwijderen mislukt', 'error');
        }
        setDeletingGalleryId(null);
    };

    const handleCreateGroup = async (data: Partial<IntroGroup>) => {
        setSavingGroup(true);
        const res = await createGroup(data);
        if (res.success) {
            await reloadGroups();
            showToast('Groepje aangemaakt', 'success');
        } else {
            showToast(res.error || 'Aanmaken mislukt', 'error');
        }
        setSavingGroup(false);
    };

    const handleUpdateGroup = async (id: number, data: Partial<IntroGroup>) => {
        setSavingGroup(true);
        const res = await updateGroup(id, data);
        if (res.success) {
            await reloadGroups();
            showToast('Groepje bijgewerkt', 'success');
        } else {
            showToast(res.error || 'Bijwerken mislukt', 'error');
        }
        setSavingGroup(false);
    };

    const handleDeleteGroup = async (id: number) => {
        setDeletingGroupId(id);
        const res = await deleteGroup(id);
        if (res.success) {
            setGroups(prev => prev.filter(g => g.id !== id));
            showToast('Groepje verwijderd', 'success');
        } else {
            showToast(res.error || 'Verwijderen mislukt', 'error');
        }
        setDeletingGroupId(null);
    };

    const handleAddGroupLeader = async (groupId: number, userId: string) => {
        const res = await addGroupLeader(groupId, userId);
        if (res.success) {
            await reloadGroups();
            showToast('Ouder toegevoegd', 'success');
        } else {
            showToast(res.error || 'Toevoegen mislukt', 'error');
        }
    };

    const handleRemoveGroupLeader = async (groupId: number, userId: string) => {
        const res = await removeGroupLeader(groupId, userId);
        if (res.success) {
            await reloadGroups();
            showToast('Ouder verwijderd', 'success');
        } else {
            showToast(res.error || 'Verwijderen mislukt', 'error');
        }
    };

    const handleExport = () => {
        const dateStr = new Date().toISOString().split('T')[0];

        if (activeTab === 'signups') {
            const data = signups.map(s => ({
                Voornaam: s.first_name,
                Achternaam: s.last_name,
                Email: s.email,
                Telefoon: s.phone_number,
                Geboortedatum: s.date_of_birth || '',
                'Favoriete GIF': s.favorite_gif || ''
            }));
            downloadCSV(data, `intro-aanmeldingen-${dateStr}.csv`);
        } else if (activeTab === 'parents') {
            const data = parents.map(p => ({
                Voornaam: p.first_name || '',
                Achternaam: p.last_name || '',
                Email: p.email || '',
                Telefoon: p.phone_number || '',
                Motivatie: p.motivation || ''
            }));
            downloadCSV(data, `intro-ouders-${dateStr}.csv`);
        }
    };

    return (
        <Stack gap="sm" w="100%">
            <IntroFilters
                activeTab={activeTab}
                onTabChange={setActiveTab}
                onExport={handleExport}
                counts={{
                    signups: signups.length,
                    parents: parents.length,
                    planning: planning.length,
                    confidants: confidants.length,
                    gallery: gallery.length,
                    groups: groups.length
                }}
                studentSignupsOpen={initialStudentSignupsOpen}
                parentSignupsOpen={initialParentSignupsOpen}
            />


            <Stack gap="md" w="100%">
                {activeTab === 'signups' && (
                    <IntroSignupsTab
                        signups={signups}
                        onDelete={handleDeleteSignup}
                        onUpdate={handleUpdateSignup}
                        onExport={handleExport}
                        deletingId={deletingSignupId}
                    />
                )}
                {activeTab === 'parents' && (
                    <IntroParentsTab
                        parents={parents}
                        onDelete={handleDeleteParent}
                        onUpdate={handleUpdateParentSignup}
                        onExport={handleExport}
                        deletingId={deletingParentId}
                    />
                )}
                {activeTab === 'planning' && (
                    <IntroPlanningTab
                        planning={planning}
                        onSave={handleSavePlanning}
                        onDelete={handleDeletePlanning}
                        saving={savingPlanning}
                        deletingId={deletingPlanningId}
                        initialPlanningImage={initialPlanningImage}
                        initialInfoBooklet={initialInfoBooklet}
                    />
                )}
                {activeTab === 'confidants' && (
                    <IntroConfidantsTab
                        confidants={confidants}
                        onSave={handleSaveConfidant}
                        onDelete={handleDeleteConfidant}
                        saving={savingConfidant}
                        deletingId={deletingConfidantId}
                    />
                )}
                {activeTab === 'gallery' && (
                    <IntroGalleryTab
                        items={gallery}
                        onUpload={handleUploadGalleryImage}
                        onUpdateAlt={handleUpdateGalleryAlt}
                        onReorder={handleReorderGallery}
                        onDelete={handleDeleteGalleryItem}
                        uploading={uploadingGallery}
                        reordering={reorderingGallery}
                        savingId={savingGalleryId}
                        deletingId={deletingGalleryId}
                    />
                )}
                {activeTab === 'groups' && (
                    <IntroGroupsTab
                        groups={groups}
                        approvedOuders={approvedOuders}
                        onCreate={handleCreateGroup}
                        onUpdate={handleUpdateGroup}
                        onDelete={handleDeleteGroup}
                        onAddLeader={handleAddGroupLeader}
                        onRemoveLeader={handleRemoveGroupLeader}
                        saving={savingGroup}
                        deletingId={deletingGroupId}
                    />
                )}
            </Stack>
        </Stack>
    );
}
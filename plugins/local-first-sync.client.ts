import type { Database } from '@/models/database.types';
import { flushQuizAttemptOutbox, isOnline } from '@/composables/use-local-first';

export default defineNuxtPlugin(() => {
    const supabase = useSupabaseClient<Database>();

    const flush = async () => {
        if (!isOnline()) return;

        try {
            const {
                data: { user },
            } = await supabase.auth.getUser();
            if (!user) return;

            const result = await flushQuizAttemptOutbox(supabase, user.id);
            if (result.syncedCount > 0) {
                const { usePointStore } = await import('@/store/point.store');
                const { useBadgeStore } = await import('@/store/badge.store');
                const { useDailyMissionStore } = await import('@/store/dailyMission.store');
                const badgeStore = useBadgeStore();

                if (result.newBadges.length > 0) {
                    badgeStore.newlyEarnedBadges = result.newBadges;
                    badgeStore.showUnlockDialog = true;
                }

                await Promise.all([
                    usePointStore().fetchPointSummary(),
                    badgeStore.fetchBadges(),
                    useDailyMissionStore().fetchMissions(),
                ]);

                window.dispatchEvent(
                    new CustomEvent('local-first:synced', {
                        detail: { syncedCount: result.syncedCount },
                    }),
                );
            }
        } catch (error) {
            console.warn('Local-first synchronization will retry later:', error);
        }
    };

    window.addEventListener('online', flush);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void flush();
    });

    void flush();
});

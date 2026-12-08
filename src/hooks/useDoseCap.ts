import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useActiveProfileId } from '@/hooks/useActiveProfileId';
import { calculateDoseCap, type DoseCap } from '@/lib/doseCapPolicy';

export type { DoseCap } from '@/lib/doseCapPolicy';

export const useDoseCap = (userId: string | undefined) => {
  const [doseCap, setDoseCap] = useState<DoseCap>(() => calculateDoseCap(null, 0, null));
  const [isLoading, setIsLoading] = useState(true);
  const activeProfileId = useActiveProfileId();
  const requestId = useRef(0);

  const fetchDoseCap = useCallback(async () => {
    const id = ++requestId.current;
    if (!userId) {
      setDoseCap(calculateDoseCap(null, 0, null));
      setIsLoading(false);
      return;
    }
    try {
      let pq = supabase
        .from('profiles')
        .select('daily_cap_minutes, session_cap_minutes, enforce_dose_caps')
        .eq('user_id', userId);
      if (activeProfileId) pq = pq.eq('id', activeProfileId);
      const { data: profile, error: profileError } = await pq.maybeSingle();
      if (profileError) throw profileError;

      // Use the local calendar day instead of UTC midnight.
      const start = new Date();
      start.setHours(0, 0, 0, 0);
      const end = new Date(start);
      end.setDate(end.getDate() + 1);
      let sq = supabase
        .from('sessions')
        .select('duration_sec, ended_at')
        .eq('user_id', userId)
        .gte('started_at', start.toISOString())
        .lt('started_at', end.toISOString())
        .order('ended_at', { ascending: false, nullsFirst: false });
      if (activeProfileId) sq = sq.eq('profile_id', activeProfileId);
      const { data: sessions, error: sessionsError } = await sq;
      if (sessionsError) throw sessionsError;

      const todayMinutes = sessions?.reduce((sum, s) => {
        return sum + (s.duration_sec ? Math.round(s.duration_sec / 60) : 0);
      }, 0) || 0;
      const lastSessionEnded = sessions?.[0]?.ended_at
        ? new Date(sessions[0].ended_at)
        : null;

      if (id === requestId.current) {
        setDoseCap(calculateDoseCap(profile, todayMinutes, lastSessionEnded));
      }
    } catch (error) {
      console.error('Error fetching dose cap:', error);
    } finally {
      if (id === requestId.current) setIsLoading(false);
    }
  }, [userId, activeProfileId]);

  useEffect(() => {
    setIsLoading(true);
    void fetchDoseCap();
    const interval = setInterval(fetchDoseCap, 60000);
    return () => {
      clearInterval(interval);
      requestId.current++;
    };
  }, [fetchDoseCap]);

  // Recompute the entire policy after a session, not just remaining minutes.
  const refresh = useCallback(async () => {
    setIsLoading(true);
    await fetchDoseCap();
  }, [fetchDoseCap]);

  return { doseCap, isLoading, refresh };
};

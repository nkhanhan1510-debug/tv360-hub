import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { loadForSession } from '@/data';
import { setActor, useCollection } from '@/data/store';
import { isSupabaseMode, supabase } from '@/data/supabaseClient';
import type { ID, Staff, SystemRole } from '@/types';
import { isManagerRole, roleCan, type Action } from './permissions';

const LOCAL_KEY = 'tv360hub:v1:session';

export interface AuthState {
  /** 'local' = demo mode (pick a staff), 'supabase' = real auth */
  mode: 'local' | 'supabase';
  /** staff record of the logged-in user (null if not logged in or no matching staff) */
  currentStaff: Staff | null;
  /** Supabase auth email (supabase mode) */
  authEmail: string | null;
  /** auth initialisation finished */
  loading: boolean;
  role: SystemRole | null;
  can: (action: Action) => boolean;
  isManager: boolean;
  isAdmin: boolean;
  /** local mode: log in as staff */
  loginAsStaff: (staffId: ID) => void;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const staffList = useCollection('staff');
  const [localId, setLocalId] = useState<ID | null>(() => (isSupabaseMode ? null : localStorage.getItem(LOCAL_KEY)));
  const [authEmail, setAuthEmail] = useState<string | null>(null);
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(isSupabaseMode);

  useEffect(() => {
    if (!supabase) return;
    // Data is loaded per session (RLS needs the JWT): load on sign-in / initial session, clear on sign-out.
    const apply = (session: Session | null) => {
      setAuthEmail(session?.user.email ?? null);
      setAuthUserId(session?.user.id ?? null);
      void loadForSession(session?.user.id ?? null).finally(() => setLoading(false));
    };
    void supabase.auth.getSession().then(({ data }) => apply(data.session));
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') return apply(null);
      if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'USER_UPDATED' || event === 'TOKEN_REFRESHED') {
        if (session) apply(session);
        else if (event === 'INITIAL_SESSION') apply(null);
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const currentStaff = useMemo<Staff | null>(() => {
    if (isSupabaseMode) {
      if (!authEmail && !authUserId) return null;
      return (
        staffList.find((s) => s.authUserId && s.authUserId === authUserId) ??
        staffList.find((s) => s.email && s.email.toLowerCase() === authEmail?.toLowerCase()) ??
        null
      );
    }
    return staffList.find((s) => s.id === localId) ?? null;
  }, [staffList, localId, authEmail, authUserId]);

  useEffect(() => setActor(currentStaff?.id ?? null), [currentStaff?.id]);

  const loginAsStaff = useCallback((id: ID) => {
    localStorage.setItem(LOCAL_KEY, id);
    setLocalId(id);
  }, []);

  const signInWithPassword = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new Error('Chưa cấu hình Supabase');
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Email hoặc mật khẩu không đúng' : error.message);
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (!supabase) throw new Error('Chưa cấu hình Supabase');
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: window.location.origin } });
    if (error) throw new Error(error.message);
  }, []);

  const logout = useCallback(async () => {
    if (supabase) await supabase.auth.signOut();
    localStorage.removeItem(LOCAL_KEY);
    setLocalId(null);
  }, []);

  const role = currentStaff?.systemRole ?? null;
  const value: AuthState = {
    mode: isSupabaseMode ? 'supabase' : 'local',
    currentStaff,
    authEmail,
    loading,
    role,
    can: (a) => roleCan(role, a),
    isManager: isManagerRole(role),
    isAdmin: role === 'admin',
    loginAsStaff,
    signInWithPassword,
    signInWithGoogle,
    logout,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** const { currentStaff, can, isManager } = useAuth(); */
export function useAuth(): AuthState {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAuth must be used inside <AuthProvider>');
  return c;
}

/** Shorthand: current staff (non-null inside authenticated routes). */
export function useCurrentStaff(): Staff {
  const { currentStaff } = useAuth();
  if (!currentStaff) throw new Error('No current staff');
  return currentStaff;
}

import React, { createContext, useContext, useState, useEffect, type ReactNode } from 'react';
import toast from 'react-hot-toast';

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: 'ADMIN' | 'EMPLOYEE';
  avatarUrl: string | null;
  team: { id: string; name: string } | null;
  mustChangePassword?: boolean;
}

interface AuthContextType {
  user: User | null;
  accessToken: string | null;
  isLoading: boolean;
  login: (email: string, password: string, rememberMe: boolean) => Promise<void>;
  logout: () => Promise<void>;
  changePassword: (newPassword: string, oldPassword?: string) => Promise<void>;
  refreshAccessToken: () => Promise<string | null>;
  fetchWithAuth: (input: RequestInfo, init?: RequestInit) => Promise<Response>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

let activeRefreshPromise: Promise<string | null> | null = null;

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Custom fetch wrapper that automatically appends the Bearer token
  const fetchWithAuth = async (input: RequestInfo, init?: RequestInit): Promise<Response> => {
    let currentToken = accessToken || (() => {
      try {
        return localStorage.getItem('desktime_auth_token');
      } catch {
        return null;
      }
    })();

    // Check if token is about to expire, or we can just append it
    const headers = new Headers(init?.headers || {});
    if (currentToken) {
      headers.set('Authorization', `Bearer ${currentToken}`);
    }

    const mergedInit = {
      ...init,
      headers,
      credentials: 'include' as RequestCredentials,
    };

    let response = await fetch(input, mergedInit);

    // If token expired or missing (401), try refreshing it once
    if (response.status === 401) {
      console.log('Access token expired. Attempting silent refresh...');
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        console.warn('Network offline during 401. Retaining session.');
        return response;
      }
      const newToken = await refreshAccessToken();
      if (newToken) {
        headers.set('Authorization', `Bearer ${newToken}`);
        response = await fetch(input, { ...mergedInit, headers });
      }
    } else if (response.status === 429) {
      // Temporary rate limit throttle: retry once after 1.5 seconds
      console.warn('Rate limit response received. Retrying in 1.5s...');
      await new Promise((resolve) => setTimeout(resolve, 1500));
      response = await fetch(input, mergedInit);
    }

    return response;
  };

  const refreshAccessToken = async (): Promise<string | null> => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      console.warn('Cannot refresh token while offline. Retaining session.');
      return null;
    }

    if (activeRefreshPromise) {
      return activeRefreshPromise;
    }

    activeRefreshPromise = (async () => {
      try {
        const storedRefreshToken = localStorage.getItem('desktime_refresh_token');
        const res = await fetch('/api/auth/refresh-token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ refreshToken: storedRefreshToken || undefined }),
        });

        if (!res.ok) {
          // Strictly only logout if server explicitly rejected with 401/403
          if (res.status === 401 || res.status === 403) {
            console.warn('Refresh token rejected by server with 401/403.');
            setUser(null);
            setAccessToken(null);
            try {
              localStorage.removeItem('desktime_auth_token');
              localStorage.removeItem('desktime_refresh_token');
              localStorage.removeItem('desktime_auth_user');
            } catch (e) {}
          }
          throw new Error('Session expired');
        }

        const data = await res.json();
        setAccessToken(data.accessToken);
        try {
          localStorage.setItem('desktime_auth_token', data.accessToken);
          if (data.refreshToken) {
            localStorage.setItem('desktime_refresh_token', data.refreshToken);
          }
        } catch (e) {}
        return data.accessToken;
      } catch (err) {
        // Network errors or temporary disconnections must NOT log out the user
        return null;
      } finally {
        activeRefreshPromise = null;
      }
    })();

    return activeRefreshPromise;
  };

  const loadCurrentUser = async (token: string) => {
    try {
      const res = await fetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${token}` },
        credentials: 'include',
      });

      if (res.ok) {
        const data = await res.json();
        setUser(data.user);
        try {
          localStorage.setItem('desktime_auth_user', JSON.stringify(data.user));
        } catch (e) {}
      }
    } catch (err) {
      console.warn('loadCurrentUser warning:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const login = async (email: string, password: string, rememberMe: boolean) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, rememberMe }),
      credentials: 'include',
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || 'Login failed');
    }

    setAccessToken(data.accessToken);
    setUser(data.user);
    try {
      localStorage.setItem('desktime_auth_token', data.accessToken);
      if (data.refreshToken) {
        localStorage.setItem('desktime_refresh_token', data.refreshToken);
      }
      localStorage.setItem('desktime_auth_user', JSON.stringify(data.user));
    } catch (e) {}
    if (typeof window !== 'undefined' && (window as any).electronAPI?.syncSession) {
      try {
        (window as any).electronAPI.syncSession(data.accessToken, true, data.user?.role || 'EMPLOYEE', false, false, data.refreshToken, data.user);
      } catch (e) {}
    }
    toast.success(`Welcome back, ${data.user.firstName}!`);
  };

  const changePassword = async (newPassword: string, oldPassword?: string) => {
    const res = await fetchWithAuth('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newPassword, oldPassword }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.message || 'Failed to update password');
    }

    if (user) {
      const updatedUser = { ...user, mustChangePassword: false };
      setUser(updatedUser);
      try {
        localStorage.setItem('desktime_auth_user', JSON.stringify(updatedUser));
      } catch (e) {}
    }
    toast.success('Password updated successfully');
  };

  const logout = async () => {
    try {
      const storedRefreshToken = localStorage.getItem('desktime_refresh_token');
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (accessToken) {
        headers['Authorization'] = `Bearer ${accessToken}`;
      }
      await fetch('/api/auth/logout', { 
        method: 'POST',
        headers,
        credentials: 'include',
        body: JSON.stringify({ refreshToken: storedRefreshToken }),
      });
    } catch (e) {
      console.error('Logout error', e);
    } finally {
      setUser(null);
      setAccessToken(null);
      try {
        localStorage.removeItem('desktime_auth_token');
        localStorage.removeItem('desktime_refresh_token');
        localStorage.removeItem('desktime_auth_user');
      } catch (e) {}
      if (typeof window !== 'undefined' && (window as any).electronAPI) {
        try {
          (window as any).electronAPI.logout?.();
          (window as any).electronAPI.syncSession?.(null, false, 'EMPLOYEE', true, false, null);
        } catch (e) {}
      }
      toast.success('Logged out successfully');
    }
  };

  // Run on startup
  useEffect(() => {
    const initAuth = async () => {
      // 0. Seamless auto-login: Restore native session from Electron wrapper across updates
      if (typeof window !== 'undefined' && (window as any).electronAPI?.getInitialSession) {
        try {
          const nativeSession = (window as any).electronAPI.getInitialSession();
          if (nativeSession?.token && nativeSession?.refreshToken) {
            localStorage.setItem('desktime_auth_token', nativeSession.token);
            localStorage.setItem('desktime_refresh_token', nativeSession.refreshToken);
            setAccessToken(nativeSession.token);
            if (nativeSession.user) {
              setUser(nativeSession.user);
              localStorage.setItem('desktime_auth_user', JSON.stringify(nativeSession.user));
              setIsLoading(false);
            }
          }
        } catch (e) {}
      }

      // 1. Immediately restore cached session so user never sees an unnecessary login screen
      const cachedToken = localStorage.getItem('desktime_auth_token');
      const cachedUser = localStorage.getItem('desktime_auth_user');
      if (cachedToken && cachedUser) {
        try {
          setUser(JSON.parse(cachedUser));
          setAccessToken(cachedToken);
          setIsLoading(false);
        } catch (e) {}
      }

      // 2. Validate / refresh in background or fetch current user
      try {
        if (cachedToken && !cachedUser) {
          // Token exists from native session but user details not yet fetched
          await loadCurrentUser(cachedToken);
        } else {
          const token = await refreshAccessToken();
          if (token) {
            await loadCurrentUser(token);
          } else if (!cachedToken) {
            setUser(null);
            setAccessToken(null);
            setIsLoading(false);
          }
        }
      } catch (e) {
        console.warn('initAuth background check:', e);
      } finally {
        setIsLoading(false);
      }
    };

    initAuth();
  }, []);

  // Listen for native token refreshes from Electron desktop tray & auto-resume on internet reconnect
  useEffect(() => {
    if (typeof window !== 'undefined' && (window as any).electronAPI?.onTokenRefreshed) {
      (window as any).electronAPI.onTokenRefreshed((data: { token: string; refreshToken?: string }) => {
        if (data?.token) {
          console.log('🔄 [AuthContext] Synced token refreshed from native desktop tray.');
          setAccessToken(data.token);
          try {
            localStorage.setItem('desktime_auth_token', data.token);
            if (data.refreshToken) {
              localStorage.setItem('desktime_refresh_token', data.refreshToken);
            }
          } catch (e) {}
        }
      });
    }

    const handleOnline = () => {
      console.log('🌐 [Network] Internet reconnected. Silently validating session...');
      refreshAccessToken().then((newToken) => {
        if (newToken) loadCurrentUser(newToken);
      });
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, []);

  // Interval token refresher (only run in browser, NEVER inside desktop app where tray already refreshes!)
  useEffect(() => {
    if (!accessToken) return;
    if (typeof window !== 'undefined' && (window as any).electronAPI) {
      console.log('🖥️ [AuthContext] Running inside Desktop App. Delegating token renewal to tray process.');
      return;
    }

    const interval = setInterval(async () => {
      console.log('Proactive access token renewal in browser...');
      await refreshAccessToken();
    }, 25 * 60 * 1000); // Proactively renew every 25 minutes before 2-hour expiry

    return () => clearInterval(interval);
  }, [accessToken]);

  return (
    <AuthContext.Provider
      value={{
        user,
        accessToken,
        isLoading,
        login,
        logout,
        changePassword,
        refreshAccessToken,
        fetchWithAuth,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

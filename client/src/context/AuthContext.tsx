import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import toast from 'react-hot-toast';

export interface User {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: 'ADMIN' | 'EMPLOYEE';
  avatarUrl: string | null;
  team: { id: string; name: string } | null;
}

interface AuthContextType {
  user: User | null;
  accessToken: string | null;
  isLoading: boolean;
  login: (email: string, password: string, rememberMe: boolean) => Promise<void>;
  logout: () => Promise<void>;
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
    let currentToken = accessToken;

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

    // If token expired (401), try refreshing it once
    if (response.status === 401 && currentToken) {
      console.log('Access token expired. Attempting silent refresh...');
      const newToken = await refreshAccessToken();
      if (newToken) {
        headers.set('Authorization', `Bearer ${newToken}`);
        response = await fetch(input, { ...init, headers });
      } else {
        // Refresh token expired too, logout user
        setUser(null);
        setAccessToken(null);
      }
    }

    return response;
  };

  const refreshAccessToken = async (): Promise<string | null> => {
    if (activeRefreshPromise) {
      console.log('Reusing active refresh token request promise...');
      return activeRefreshPromise;
    }

    activeRefreshPromise = (async () => {
      try {
        const res = await fetch('/api/auth/refresh-token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
        });

        if (!res.ok) {
          throw new Error('Session expired');
        }

        const data = await res.json();
        setAccessToken(data.accessToken);
        return data.accessToken;
      } catch (err) {
        setAccessToken(null);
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
      } else {
        setUser(null);
        setAccessToken(null);
      }
    } catch (err) {
      setUser(null);
      setAccessToken(null);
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
    toast.success(`Welcome back, ${data.user.firstName}!`);
  };

  const logout = async () => {
    try {
      await fetch('/api/auth/logout', { 
        method: 'POST',
        credentials: 'include',
      });
    } catch (e) {
      console.error('Logout error', e);
    } finally {
      setUser(null);
      setAccessToken(null);
      toast.success('Logged out successfully');
    }
  };

  // Run on startup
  useEffect(() => {
    const initAuth = async () => {
      const token = await refreshAccessToken();
      if (token) {
        await loadCurrentUser(token);
      } else {
        setIsLoading(false);
      }
    };

    initAuth();
  }, []);

  // Interval token refresher (every 14 minutes)
  useEffect(() => {
    if (!accessToken) return;

    const interval = setInterval(async () => {
      console.log('Automatic access token renewal...');
      await refreshAccessToken();
    }, 14 * 60 * 1000);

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

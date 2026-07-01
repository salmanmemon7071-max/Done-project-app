import { createContext, useContext, useState, useEffect, type ReactNode } from "react";
import { useGetMe, getGetMeQueryKey, setAuthTokenGetter } from "@workspace/api-client-react";
import { safeStorage } from "@/lib/safeStorage";
import { useQueryClient } from "@tanstack/react-query";

// Route the API client's bearer token through safeStorage so authentication
// keeps working (in-memory) even when the browser blocks localStorage. This
// must match the store AuthContext writes to, or blocked-storage sessions 401.
setAuthTokenGetter(() => safeStorage.getItem("auth_token"));

interface AuthUser {
  id: number;
  username: string;
  name: string | null;
  email: string | null;
  role: string;
  status: string;
  isOnline: boolean;
  lastSeen: string | null;
  createdAt: string;
}

interface AuthContextType {
  user: AuthUser | null;
  token: string | null;
  isLoading: boolean;
  login: (token: string, user: AuthUser) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType>({
  user: null, token: null, isLoading: true,
  login: () => {}, logout: () => {},
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(() => safeStorage.getItem("auth_token"));
  const [user, setUser] = useState<AuthUser | null>(null);
  const queryClient = useQueryClient();

  const { data: me, isLoading } = useGetMe({
    query: { enabled: !!token, retry: false, queryKey: getGetMeQueryKey() },
  });

  useEffect(() => {
    if (me) setUser(me as unknown as AuthUser);
  }, [me]);

  function login(newToken: string, newUser: AuthUser) {
    safeStorage.setItem("auth_token", newToken);
    setToken(newToken);
    setUser(newUser);
  }

  function logout() {
    safeStorage.removeItem("auth_token");
    setToken(null);
    setUser(null);
    queryClient.clear();
    window.location.href = "/login";
  }

  return (
    <AuthContext.Provider value={{ user, token, isLoading: !!token && isLoading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

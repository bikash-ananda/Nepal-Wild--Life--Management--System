import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "@/api/apiClient";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [authChecked, setAuthChecked] = useState(false);

  const checkUserAuth = useCallback(async () => {
    setIsLoadingAuth(true);
    try {
      const currentUser = await api.auth.me();
      setUser(currentUser);
      try { localStorage.setItem("wlms-offline-user", JSON.stringify({ id: currentUser.id, role: currentUser.role, full_name: currentUser.full_name })); } catch {}
    } catch (error) {
      if (error?.status === 401 || error?.status === 403) {
        try { localStorage.removeItem("wlms-offline-user"); } catch {}
        setUser(null);
      } else {
        try {
          const cachedUser = JSON.parse(localStorage.getItem("wlms-offline-user") || "null");
          const cachedRole = cachedUser?.role;
          const role = cachedRole === "admin" || cachedRole === "super_admin"
            ? "super_admin"
            : ["researcher", "reviewer"].includes(cachedRole)
              ? "researcher"
              : ["farmer", "camera_owner"].includes(cachedRole) ? cachedRole
                : cachedRole ? "user" : null;
          setUser(cachedUser?.id && role ? { ...cachedUser, role } : null);
        } catch { setUser(null); }
      }
    } finally {
      setIsLoadingAuth(false);
      setAuthChecked(true);
    }
  }, []);

  useEffect(() => { checkUserAuth(); }, [checkUserAuth]);

  const logout = useCallback(async (shouldRedirect = true) => {
    await api.auth.logout();
    try { localStorage.removeItem("wlms-offline-user"); } catch {}
    setUser(null);
    if (shouldRedirect && typeof window !== "undefined") window.location.assign("/login");
  }, []);

  const navigateToLogin = useCallback(() => api.auth.redirectToLogin(window.location.href), []);

  return (
    <AuthContext.Provider value={{
      user,
      isAuthenticated: Boolean(user),
      isLoadingAuth,
      isLoadingPublicSettings: false,
      authError: null,
      appPublicSettings: null,
      authChecked,
      logout,
      navigateToLogin,
      checkUserAuth,
      checkAppState: checkUserAuth,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within an AuthProvider");
  return context;
}

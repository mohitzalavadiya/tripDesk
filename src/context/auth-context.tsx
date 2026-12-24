"use client";

import { invalidateApiCache, setApiCacheScope } from "@/lib/api-client/request-cache";
import { createClient } from "@/lib/supabase/client";
import {
  evaluateStaffPermission,
  DEFAULT_STAFF_PERMISSIONS,
  StaffPermissionsProfileMap,
} from "@/lib/auth/permissions";
import { usePathname } from "next/navigation";
import * as React from "react";
import { toast } from "sonner";

export type PlatformRole = "PLATFORM_OWNER" | "AGENCY_OWNER" | "AGENCY_STAFF" | "TRIPDESK_OWNER";

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: PlatformRole;
  agencyId: string | null;
  agencyName?: string;
  avatar?: string;
}

export interface AgencyAccount {
  id: string;
  name: string;
  slug?: string;
  ownerName?: string;
  email?: string;
  phone?: string;
  city?: string;
  plan?: string;
  planStatus?: string;
  billingCycle?: string;
  annualFee?: number;
  monthlyFee?: number;
  tripsThisMonth?: number;
  activeCustomers?: number;
  renewalDate?: string;
  joinedDate?: string;
  logo?: string;
}

export interface SubscriptionAccessInfo {
  status: string;
  hasFullAccess: boolean;
  isReadOnly: boolean;
  canRead: boolean;
  canWrite: boolean;
  trialDaysRemaining: number;
  planName?: string;
}

interface AuthContextType {
  currentUser: UserProfile;
  currentAgency: AgencyAccount;
  agencies: AgencyAccount[];
  subscriptionAccess: SubscriptionAccessInfo | null;
  isLoading: boolean;
  isPlatformOwner: boolean;
  isAgencyOwner: boolean;
  isAgencyStaff: boolean;
  staffPermissions: StaffPermissionsProfileMap | null;
  hasStaffPermission: (moduleKey: string, actionKey?: string) => boolean;
  updateAgencyStatus: (
    agencyId: string,
    status: "Active" | "Trial" | "Suspended"
  ) => void;
  registerAgency: (data: Partial<AgencyAccount>) => AgencyAccount;
  logout: () => Promise<void>;
  refreshAuth: () => Promise<void>;
}

const defaultUser: UserProfile = {
  id: "",
  name: "Loading...",
  email: "",
  role: "AGENCY_OWNER",
  agencyId: null,
};

const defaultAgency: AgencyAccount = {
  id: "",
  name: "Your Travel Desk Workspace",
  email: "",
  phone: "",
  city: "",
  plan: "Free",
  planStatus: "Active",
  billingCycle: "Monthly",
  annualFee: 0,
  monthlyFee: 0,
  tripsThisMonth: 0,
  activeCustomers: 0,
  renewalDate: "",
  joinedDate: "",
};

const AuthContext = React.createContext<AuthContextType | undefined>(undefined);

const PUBLIC_AUTH_PATHS = [
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
  "/verify-email",
  "/accept-invitation",
  "/auth",
  "/trip",
  "/q",
  "/b",
  "/customer/login",
];

function isPublicAuthPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  return PUBLIC_AUTH_PATHS.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [currentUser, setCurrentUser] = React.useState<UserProfile>(defaultUser);
  const [currentAgency, setCurrentAgency] = React.useState<AgencyAccount>(defaultAgency);
  const [agencies, setAgencies] = React.useState<AgencyAccount[]>([]);
  const [subscriptionAccess, setSubscriptionAccess] =
    React.useState<SubscriptionAccessInfo | null>(null);
  const [staffPermissions, setStaffPermissions] =
    React.useState<StaffPermissionsProfileMap | null>(null);
  const [isLoading, setIsLoading] = React.useState<boolean>(true);
  const sessionRequestIdRef = React.useRef<number>(0);
  const inFlightFetchRef = React.useRef<Promise<void> | null>(null);
  const failedSyncPathRef = React.useRef<string | null>(null);
  const loadedUserIdRef = React.useRef<string | null>(null);
  const pathnameRef = React.useRef<string | null>(pathname);
  pathnameRef.current = pathname;
  const prevPathnameRef = React.useRef<string | null>(pathname);

  const fetchSession = React.useCallback(async () => {
    if (inFlightFetchRef.current) {
      return inFlightFetchRef.current;
    }

    const requestId = ++sessionRequestIdRef.current;
    setIsLoading(true);

    const runFetch = (async () => {
      try {
        const res = await fetch("/api/auth/me", {
          cache: "no-store",
        });

        if (requestId !== sessionRequestIdRef.current) return;

        if (res.ok) {
          const json = await res.json();
          if (requestId !== sessionRequestIdRef.current) return;
          if (json.success && json.data) {
            const u = json.data.user;
            const a = json.data.agency;
            const role = u.role as PlatformRole;

            failedSyncPathRef.current = null;
            loadedUserIdRef.current = u.id || null;
            setApiCacheScope(`${u.id}:${u.agencyId || "none"}`);
            setCurrentUser({
              id: u.id,
              name: u.name || "Your Travel Desk User",
              email: u.email || "",
              role: role,
              agencyId: u.agencyId || null,
              agencyName: a?.name,
            });

            if (a) {
              const agencyObj: AgencyAccount = {
                id: a.id,
                name: a.name,
                email: a.email || "",
                phone: a.phone || "",
                city: a.address || "",
                plan: json.data.subscriptionAccess?.planName || "Free",
                planStatus: json.data.subscriptionAccess?.status || "Active",
                billingCycle: "Monthly",
                annualFee: 0,
                monthlyFee: 0,
                tripsThisMonth: 0,
                activeCustomers: 0,
                renewalDate: "",
                joinedDate: "",
              };
              setCurrentAgency(agencyObj);
              setAgencies([agencyObj]);
            }

            setSubscriptionAccess(json.data.subscriptionAccess || null);
            setStaffPermissions(json.data.staffPermissions || null);
          }
        } else {
          const curPath = pathnameRef.current;
          if (curPath && !isPublicAuthPath(curPath)) {
            failedSyncPathRef.current = curPath;
          }
          loadedUserIdRef.current = null;
          setApiCacheScope(null);
          setCurrentUser(defaultUser);
          setCurrentAgency(defaultAgency);
          setAgencies([]);
          setSubscriptionAccess(null);
          setStaffPermissions(null);
        }
      } catch (err) {
        if (requestId !== sessionRequestIdRef.current) return;
        const curPath = pathnameRef.current;
        if (curPath && !isPublicAuthPath(curPath)) {
          failedSyncPathRef.current = curPath;
        }
        console.error("Failed to fetch authoritative session:", err);
      } finally {
        inFlightFetchRef.current = null;
        if (requestId === sessionRequestIdRef.current) {
          setIsLoading(false);
        }
      }
    })();

    inFlightFetchRef.current = runFetch;
    return runFetch;
  }, []);

  React.useEffect(() => {
    fetchSession();

    const supabase = createClient();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT") {
        loadedUserIdRef.current = null;
        setApiCacheScope(null);
        invalidateApiCache();
        sessionRequestIdRef.current += 1;
        inFlightFetchRef.current = null;
        failedSyncPathRef.current = null;
        setCurrentUser(defaultUser);
        setCurrentAgency(defaultAgency);
        setAgencies([]);
        setSubscriptionAccess(null);
        setStaffPermissions(null);
        setIsLoading(false);
      } else if (event === "SIGNED_IN") {
        const sessionUserId = session?.user?.id || null;
        if (loadedUserIdRef.current && sessionUserId && loadedUserIdRef.current === sessionUserId) {
          return;
        }
        failedSyncPathRef.current = null;
        setIsLoading(true);
        fetchSession();
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [fetchSession]);

  // Synchronize AuthContext when server-action login (POST /login -> NEXT_REDIRECT)
  // navigates from a public auth route into a protected route without remounting AuthProvider.
  React.useEffect(() => {
    const prevPath = prevPathnameRef.current;
    prevPathnameRef.current = pathname;

    if (!pathname || isPublicAuthPath(pathname)) {
      failedSyncPathRef.current = null;
      return;
    }

    const enteredProtectedRoute = prevPath !== pathname;
    if (
      enteredProtectedRoute &&
      !currentUser.id &&
      !inFlightFetchRef.current &&
      failedSyncPathRef.current !== pathname
    ) {
      fetchSession();
    }
  }, [pathname, currentUser.id, fetchSession]);

  const updateAgencyStatus = React.useCallback(
    (agencyId: string, status: "Active" | "Trial" | "Suspended") => {
      setAgencies((prev) =>
        prev.map((a) => (a.id === agencyId ? { ...a, planStatus: status } : a))
      );
      toast.success(`Agency status updated to ${status}`);
    },
    []
  );

  const registerAgency = React.useCallback(
    (data: Partial<AgencyAccount>) => {
      const newAgency: AgencyAccount = {
        id: `agency-${Date.now()}`,
        name: data.name || "New Agency",
        email: data.email || "",
        phone: data.phone || "",
        city: data.city || "",
        plan: data.plan || "Starter",
        planStatus: data.planStatus || "Trial",
        billingCycle: data.billingCycle || "Monthly",
        annualFee: data.annualFee || 0,
        monthlyFee: data.monthlyFee || 0,
        tripsThisMonth: 0,
        activeCustomers: 0,
        renewalDate: new Date().toISOString().split("T")[0],
        joinedDate: new Date().toISOString().split("T")[0],
      };
      setAgencies((prev) => [newAgency, ...prev]);
      toast.success(`Agency "${newAgency.name}" registered successfully!`);
      return newAgency;
    },
    []
  );

  const logout = React.useCallback(async () => {
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    } catch (err) {
      console.error("Error signing out:", err);
    } finally {
      setCurrentUser(defaultUser);
      setCurrentAgency(defaultAgency);
      setSubscriptionAccess(null);
      toast.success("Signed out successfully.");
      // Full page redirect to purge Next.js client router cache
      window.location.href = "/login";
    }
  }, []);

  const isAuthenticated = Boolean(currentUser.id);
  const isPlatformOwner =
    isAuthenticated &&
    (currentUser.role === "PLATFORM_OWNER" || currentUser.role === "TRIPDESK_OWNER");
  const isAgencyOwner =
    isAuthenticated &&
    currentUser.role === "AGENCY_OWNER" &&
    !isPlatformOwner;
  const isAgencyStaff = isAuthenticated && currentUser.role === "AGENCY_STAFF";

  const hasStaffPermission = React.useCallback(
    (moduleKey: string, actionKey: string = "view"): boolean => {
      if (isLoading || !currentUser.id) return false;
      if (currentUser.role === "AGENCY_OWNER") return true;
      if (currentUser.role !== "AGENCY_STAFF") return false;
      return evaluateStaffPermission(
        currentUser.role,
        staffPermissions || DEFAULT_STAFF_PERMISSIONS,
        moduleKey,
        actionKey
      );
    },
    [isLoading, currentUser.id, currentUser.role, staffPermissions]
  );

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        currentAgency,
        agencies,
        subscriptionAccess,
        isLoading,
        isPlatformOwner,
        isAgencyOwner,
        isAgencyStaff,
        staffPermissions,
        hasStaffPermission,
        updateAgencyStatus,
        registerAgency,
        logout,
        refreshAuth: fetchSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = React.useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}

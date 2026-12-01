import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useUiMode } from "@/hooks/useUiMode";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { useAuth } from "@/hooks/useAuth";
import { UiMode } from "@/contexts/UiModeContext";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { User, Users, Stethoscope, Settings } from "lucide-react";

const MODE_CONFIG: Record<UiMode, { label: string; icon: typeof User; description: string; home: string }> = {
  patient: {
    label: "Patient",
    icon: User,
    description: "Simplified recovery view",
    home: "/dashboard",
  },
  caregiver: {
    label: "Caregiver",
    icon: Users,
    description: "Progress tracking & support",
    home: "/caregiver",
  },
  clinician: {
    label: "Clinician",
    icon: Stethoscope,
    description: "Caseload, patient progress and care plans",
    home: "/clinician/dashboard",
  },
  admin: {
    label: "Admin",
    icon: Settings,
    description: "Program activity and cohort research",
    home: "/admin",
  },
};

export function ViewModeSelector() {
  const { uiMode, setUiMode } = useUiMode();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const { isAdmin, isClinician, isCaregiver, isLoading } = useUserPermissions(user?.id);

  // Only surface modes the user is actually entitled to (DB roles).
  // uiMode is presentation only; offering a mode the route guard will
  // reject would dump the user into a redirect/dead-state.
  const availableModes: UiMode[] = [
    'patient',
    ...(isCaregiver ? ['caregiver' as UiMode] : []),
    ...(isClinician ? ['clinician' as UiMode] : []),
    ...(isAdmin ? ['admin' as UiMode] : []),
  ];

  const section = pathname.split("/")[1];
  const routeMode = (section === "admin" || section === "clinician") && availableModes.includes(section)
    ? section : null;
  const activeMode = routeMode ?? (availableModes.includes(uiMode) ? uiMode : availableModes[availableModes.length - 1]);
  const loading = authLoading || isLoading;
  const Icon = MODE_CONFIG[activeMode].icon;

  useEffect(() => {
    if (!loading && activeMode !== uiMode) setUiMode(activeMode);
  }, [activeMode, loading, setUiMode, uiMode]);

  return (
    <Select value={activeMode} disabled={loading} onValueChange={(value) => {
      const mode = value as UiMode;
      setUiMode(mode);
      navigate(MODE_CONFIG[mode].home);
    }}>
      <SelectTrigger aria-label="Workspace" className="h-9 w-[108px] sm:w-[140px]">
        <SelectValue>
          <div className="flex items-center gap-2">
            {!loading && <Icon aria-hidden="true" className="h-4 w-4" />}
            <span className="text-sm">{loading ? "Workspace" : MODE_CONFIG[activeMode].label}</span>
          </div>
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {availableModes.map((mode) => {
          const { label, icon: Icon, description } = MODE_CONFIG[mode];
          return (
            <SelectItem key={mode} value={mode}>
              <div className="flex items-center gap-2">
                <Icon className="h-4 w-4" />
                <div>
                  <div className="font-medium">{label}</div>
                  <div className="text-xs text-muted-foreground">{description}</div>
                </div>
              </div>
            </SelectItem>
          );
        })}
      </SelectContent>
    </Select>
  );
}

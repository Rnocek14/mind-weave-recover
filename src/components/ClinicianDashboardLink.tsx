import { Link } from "react-router-dom";
import { Stethoscope } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useUserPermissions } from "@/hooks/useUserPermissions";
import { Button } from "@/components/ui/button";

export function ClinicianDashboardLink() {
  const { user } = useAuth();
  const { isClinician } = useUserPermissions(user?.id);
  if (!user || !isClinician) return null;

  return (
    <nav aria-label="Clinician navigation" className="flex justify-end px-4 py-2">
      <Button asChild variant="outline">
        <Link to="/clinician/dashboard">
          <Stethoscope aria-hidden="true" /> Clinician dashboard
        </Link>
      </Button>
    </nav>
  );
}

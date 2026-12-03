export function patientReviewUrl(profileId: string, sessionId: string, attemptId?: string | null) {
  const params = new URLSearchParams({ profile: profileId, session: sessionId });
  if (attemptId) params.set("attempt", attemptId);
  return "/clinician/review?" + params.toString();
}

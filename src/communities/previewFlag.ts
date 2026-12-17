// Only local development builds can expose the synthetic Communities preview.
export function enabled(dev: boolean, value?: string) {
  return dev === true && value === "true";
}
export const communitiesPreview = enabled(import.meta.env.DEV, import.meta.env.VITE_COMMUNITIES_PREVIEW);

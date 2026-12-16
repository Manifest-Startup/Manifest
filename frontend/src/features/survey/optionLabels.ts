// Stored answers keep their original wording so past responses still group together;
// only the label people see follows the current product names.
const OPTION_LABELS: Record<string, string> = {
  "Publishing an idea / pitch reel": "Publishing an idea / pitch short",
  "Pitch Reels feed": "Pitch shorts feed",
  "Browse Pitch Reels or published ideas": "Browse pitch shorts or published ideas",
  "Discovery, pitch reels, or the startup social layer": "Discovery, pitch shorts, or the startup social layer",
};
export const optionLabel = (value: string) => OPTION_LABELS[value] ?? value;

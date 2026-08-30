// Client-side feature flags.
//
// NEXT_PUBLIC_* values are inlined into the bundle at BUILD time, so changing
// this is done by setting the env var on the Vercel project and redeploying —
// which is exactly the control we want for the trial:
//   * Trial (AI off):   NEXT_PUBLIC_AI_ENABLED = "false"
//   * Normal (AI on):   unset the var (default) or set it to "true", then redeploy
//
// Two independent switches, so each group can be turned on only once it actually
// works end-to-end. Set the env var to "false" on the frontend Vercel project
// to hide a group; remove it (or set "true") and redeploy to bring it back.
//
//   NEXT_PUBLIC_AI_ENABLED           -> AI_ENABLED
//       Claude/vision features: Voice Calls, Scribble, Scan document.
//       Needs the Anthropic API key (Settings -> Integrations).
//
//   NEXT_PUBLIC_INTEGRATIONS_ENABLED -> INTEGRATIONS_ENABLED
//       Features that aren't usable in this deployment yet, either because they
//       need an external account that isn't set up yet:
//         * Documents / X-rays      (needs Supabase Storage)
//         * Reminders + Recall Due  (needs Twilio)
//       Turn back on once those credentials exist, otherwise they dead-end on
//       a "not configured" message.
export const AI_ENABLED = process.env.NEXT_PUBLIC_AI_ENABLED !== "false";
export const INTEGRATIONS_ENABLED = process.env.NEXT_PUBLIC_INTEGRATIONS_ENABLED !== "false";

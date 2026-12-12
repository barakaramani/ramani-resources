// Sends a Tools signup to the ramani-leads Worker, which adds it to the MQL Tracker sheet:
// the Prospects tab, and the Leads tab when the person is an MQL.
// Settings: TRACKER_URL (the Worker link) and TRACKER_KEY (secret; in the sheet: Ramani menu, Show the Tools key).
// Without both, nothing is sent and the site works as before.
export async function toTracker(env, lead) {
  if (!env.TRACKER_URL || !env.TRACKER_KEY) return { skipped: true };
  const res = await fetch(String(env.TRACKER_URL).replace(/\/+$/, "") + "/tools", {
    method: "POST",
    headers: { "content-type": "application/json", "x-ramani-secret": env.TRACKER_KEY },
    body: JSON.stringify(lead),
  });
  return { ok: res.ok, status: res.status };
}

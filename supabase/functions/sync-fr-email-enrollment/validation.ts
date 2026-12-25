export type RosterRow = { email: string; ops_agent_id: string };

export function validRoster(rows: unknown, minimum = 1): rows is RosterRow[] {
  if (!Array.isArray(rows) || rows.length < minimum || rows.length > 500) return false;
  const emails = new Set<string>(), ids = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row !== "object" ||
        typeof row.email !== "string" || typeof row.ops_agent_id !== "string" ||
        !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(row.email) || row.email !== row.email.toLowerCase() ||
        !/^[0-9]+$/.test(row.ops_agent_id) ||
        emails.has(row.email) || ids.has(row.ops_agent_id)) return false;
    emails.add(row.email);
    ids.add(row.ops_agent_id);
  }
  return true;
}

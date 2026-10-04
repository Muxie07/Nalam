export interface ClusterCallInput {
  callId: string;
  district: string;
  ward?: string;
  reachedAt: string;
  symptomReport?: { anyoneWithFever: boolean };
}

export interface ClusterSignal {
  district: string;
  ward?: string;
  windowStart: string;
  windowEnd: string;
  feverReports: number;
  totalReached: number;
  rate: number;
  status: 'open';
  label: 'Signal for human review';
}

export function computeClusterSignals(
  calls: ClusterCallInput[],
  now = new Date(),
  threshold = 0.1,
  minimumReports = 5,
): ClusterSignal[] {
  const start = new Date(now.getTime() - 72 * 60 * 60 * 1000);
  const groups = new Map<string, ClusterCallInput[]>();
  const uniqueCalls = new Set<string>();
  for (const call of calls) {
    const date = new Date(call.reachedAt);
    if (!call.symptomReport || date < start || date > now || uniqueCalls.has(call.callId)) continue;
    uniqueCalls.add(call.callId);
    const key = `${call.district}\u0000${call.ward ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), call]);
  }
  return [...groups.entries()].flatMap(([key, rows]) => {
    const feverReports = rows.filter((call) => call.symptomReport?.anyoneWithFever).length;
    const rate = rows.length ? feverReports / rows.length : 0;
    if (feverReports < minimumReports || rate < threshold) return [];
    const [district, ward] = key.split('\u0000');
    return [
      {
        district,
        ward: ward || undefined,
        windowStart: start.toISOString(),
        windowEnd: now.toISOString(),
        feverReports,
        totalReached: rows.length,
        rate,
        status: 'open' as const,
        label: 'Signal for human review' as const,
      },
    ];
  });
}

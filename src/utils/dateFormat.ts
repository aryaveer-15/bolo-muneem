export function formatChatTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatEntryDate(iso: string): { hi: string; roman: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { hi: '-', roman: '-' };

  const now = new Date();
  const diffDays = Math.floor(
    (new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() -
      new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) /
      (1000 * 60 * 60 * 24),
  );

  const timeStr = d.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });

  if (diffDays === 0) {
    return { hi: `आज, ${timeStr}`, roman: `Aaj, ${timeStr}` };
  }
  if (diffDays === 1) {
    return { hi: `कल, ${timeStr}`, roman: `Kal, ${timeStr}` };
  }

  const dateRoman = d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
  });
  const dateHi = d.toLocaleDateString('hi-IN', {
    day: 'numeric',
    month: 'short',
  });
  return {
    hi: `${dateHi} (${diffDays} दिन पहले)`,
    roman: `${dateRoman} (${diffDays} days ago)`,
  };
}

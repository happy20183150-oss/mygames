import type { Grade, TrackRecord } from '../shared/types';

export const formatScore = (n: number): string => Math.round(n).toLocaleString('en-US').padStart(1, '0');
export const formatAccuracy = (n: number): string => `${n.toFixed(2)}%`;

export function gradeTone(grade: Grade): 'gold' | 'ice' | 'plain' | 'fail' {
  if (grade.startsWith('SS')) return 'gold';
  if (grade === 'S' || grade === 'A') return 'ice';
  return grade === 'F' ? 'fail' : 'plain';
}

export function recordBadge(record: TrackRecord | undefined): string | null {
  if (!record) return null;
  if (record.allPrism) return 'AP';
  if (record.fullCombo) return 'FC';
  return record.cleared ? 'CLEAR' : null;
}

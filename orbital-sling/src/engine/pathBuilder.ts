import type { OrbitalNote, PathSegment } from '../shared/types';

const UP = -Math.PI / 2;
const TAU = Math.PI * 2;
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
export type Cue = Omit<OrbitalNote, 'x' | 'y' | 'exitX' | 'exitY' | 'entryHeadingRad' | 'exitHeadingRad' | 'orbit'>;

// Split the net turn equally between the two tangents. Long arcs turn the
// other way round the circle to finish on the same forward-facing fan.
function sweepSize(cue: Cue, bpm: number): number {
  const beats = (cue.endTimeSec - cue.timeSec) * bpm / 60;
  const degrees = beats >= 2.24 ? 360 : beats >= 1.49 ? 244 + (beats - 1.5) * 136 : beats * 160;
  return degrees * Math.PI / 180;
}

export function buildPath(cues: Cue[], bpm: number, durationSec: number) {
  const segments: PathSegment[] = [];
  const notes: OrbitalNote[] = [];
  let x = 0, y = 0, time = 0, heading = UP;
  const speed = 370 + (bpm - 112) * 2;
  function travel(until: number) {
    const distance = speed * (until - time);
    const endX = x + Math.cos(heading) * distance;
    const endY = y + Math.sin(heading) * distance;
    segments.push({
      type: 'line', startTimeSec: time, endTimeSec: until,
      startX: x, startY: y, endX, endY, headingRad: heading,
    });
    x = endX;
    y = endY;
    time = until;
  }

  cues.forEach((cue, i) => {
    travel(cue.timeSec);
    const note: OrbitalNote = {
      ...cue, x, y, exitX: x, exitY: y, entryHeadingRad: heading, exitHeadingRad: heading,
    };
    const tilt = wrap(heading - UP);
    const side = Math.abs(tilt) < 0.01 ? (x > 0 ? -1 : 1) : -Math.sign(tilt);
    if (cue.kind === 'tether') {
      const angle = sweepSize(cue, bpm);
      const sign = angle <= Math.PI ? side : -side;
      const startAngleRad = heading - sign * Math.PI / 2;
      const sweepRad = sign * angle;
      const radius = Math.max(56, Math.min(145, speed * (cue.endTimeSec - time) / angle));
      const centerX = x - radius * Math.cos(startAngleRad);
      const centerY = y - radius * Math.sin(startAngleRad);
      note.orbit = { centerX, centerY, radius, startAngleRad, sweepRad };
      segments.push({
        ...note.orbit, type: 'arc', startTimeSec: time, endTimeSec: cue.endTimeSec, noteId: cue.id,
      });
      x = centerX + radius * Math.cos(startAngleRad + sweepRad);
      y = centerY + radius * Math.sin(startAngleRad + sweepRad);
      time = cue.endTimeSec;
      heading += sweepRad;
    } else if (cue.kind !== 'binary') {
      // A binary gate inherits its incoming line without steering.
      let next = i + 1;
      while (cues[next]?.kind === 'binary') next++;
      const target = cues[next];
      let turn = side * (0.46 + (cue.id % 4) * 0.105);
      if (cue.kind === 'flick') {
        turn = cue.flickDir === 'left' ? -1.02 : cue.flickDir === 'right' ? 1.02 : side * 0.08;
      } else if (target?.kind === 'flick' && target.flickDir !== 'up') {
        // Approach a lateral swipe from the opposite side, so its deflection
        // remains legible even in a fast run of alternating eighths.
        const approachSide = target.flickDir === 'left' ? 1 : -1;
        turn = approachSide * (approachSide * tilt > 0.55 ? 0.26 : 0.88);
      }
      if (target?.kind === 'tether') {
        const sweep = sweepSize(target, bpm);
        if (sweep < TAU - 0.001) turn = Math.sign(turn) * Math.min(sweep, TAU - sweep) / 2;
      }
      heading = UP + turn;
    }
    note.exitX = x;
    note.exitY = y;
    note.exitHeadingRad = heading;
    notes.push(note);
  });
  travel(durationSec);
  return { segments, notes };
}

export function sampleTrajectory(segments: PathSegment[], timeSec: number) {
  // Half-open intervals assign a shared boundary to the outgoing segment.
  let lo = 0, hi = segments.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (segments[mid].endTimeSec <= timeSec) lo = mid + 1;
    else hi = mid;
  }
  const seg = segments[lo];
  if (!seg) return { x: 0, y: 0, headingRad: UP, speed: 0, activeArcNoteId: null, arcProgress: 0 };
  const dt = seg.endTimeSec - seg.startTimeSec;
  const t = (timeSec - seg.startTimeSec) / dt;
  if (seg.type === 'line') {
    // Unclamped interpolation continues the lead-in and outro without a stop.
    const dx = seg.endX - seg.startX, dy = seg.endY - seg.startY;
    return {
      x: seg.startX + t * dx, y: seg.startY + t * dy, headingRad: seg.headingRad,
      speed: Math.hypot(dx, dy) / dt, activeArcNoteId: null, arcProgress: 0,
    };
  }
  const arcProgress = Math.max(0, Math.min(1, t));
  const angle = seg.startAngleRad + seg.sweepRad * arcProgress;
  const headingRad = angle + Math.sign(seg.sweepRad) * Math.PI / 2;
  const length = seg.radius * Math.abs(seg.sweepRad);
  const coast = length * (t - arcProgress);
  return {
    x: seg.centerX + seg.radius * Math.cos(angle) + coast * Math.cos(headingRad),
    y: seg.centerY + seg.radius * Math.sin(angle) + coast * Math.sin(headingRad),
    headingRad, speed: length / dt, activeArcNoteId: t >= 0 && t < 1 ? seg.noteId : null, arcProgress,
  };
}

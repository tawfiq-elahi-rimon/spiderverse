import { ArrowRight, RotateCcw, Trophy } from 'lucide-react';
import { formatRaceTime } from '../game/courses';
import type { CourseId, RunSummary } from '../game/types';

interface CompleteModalProps {
  summary: RunSummary;
  onReplay: () => void;
  onNextCourse: (nextId: CourseId) => void;
  onReturnTitle: () => void;
}

export function CompleteModal({
  summary,
  onReplay,
  onNextCourse,
  onReturnTitle,
}: CompleteModalProps) {
  const nextCourseId: CourseId = summary.courseId === 'metroRun' ? 'freeroam' : 'metroRun';
  const nextLabel = nextCourseId === 'freeroam' ? 'Shewrapara Free Roam' : 'Mirpur 10 ↔ Bijoy Sarani Run';

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[#090d1c]/82 p-4"
      data-testid="complete-modal"
    >
      <div className="w-full max-w-md bg-[#10162c] border-2 border-[#ffd166] rounded-2xl p-6 text-white shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-[#e62432]/25 border border-[#ff4655] flex items-center justify-center">
            <Trophy className="w-6 h-6 text-[#ffd166]" />
          </div>
          <div>
            <div className="text-[11px] font-black tracking-[0.2em] uppercase text-[#ffd166]">
              DHAKA RUN COMPLETE
            </div>
            <h2 className="text-xl font-black tracking-tight">{summary.courseName}</h2>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 mt-5">
          <div className="bg-[#0b1022] border border-white/10 rounded-xl p-3">
            <div className="text-[10px] font-bold tracking-widest uppercase text-white/60">
              CLEAR TIME
            </div>
            <div className="text-2xl font-black font-mono text-white mt-0.5">
              {formatRaceTime(summary.clearTimeSec)}
            </div>
            {summary.isNewRecord && (
              <span className="inline-block mt-1 px-2 py-0.5 rounded bg-[#ffd166] text-[#10162c] text-[10px] font-black uppercase">
                NEW DHAKA PB
              </span>
            )}
          </div>
          <div className="bg-[#0b1022] border border-white/10 rounded-xl p-3">
            <div className="text-[10px] font-bold tracking-widest uppercase text-white/60">
              TOP SPEED
            </div>
            <div className="text-2xl font-black font-mono text-[#ff4655] mt-0.5">
              {summary.topSpeedKmh} <span className="text-xs text-white/70">KM/H</span>
            </div>
            <div className="text-[11px] text-white/60 mt-1">
              Best {formatRaceTime(summary.bestTimeSec)}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-2.5 mt-5">
          <button
            type="button"
            onClick={onReplay}
            className="flex items-center justify-center gap-2 py-3 rounded-lg bg-[#e62432] hover:bg-[#ff3344] border border-[#ffd166] font-black text-sm tracking-widest uppercase cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Run Again
          </button>
          <button
            type="button"
            onClick={() => onNextCourse(nextCourseId)}
            className="flex items-center justify-center gap-2 py-2.5 rounded-lg bg-[#1c4ed8] hover:bg-[#2563eb] font-bold text-xs tracking-wider uppercase cursor-pointer"
          >
            <span>{nextLabel}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onReturnTitle}
            className="py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold uppercase tracking-wider text-white/75 cursor-pointer"
          >
            Title Screen
          </button>
        </div>
      </div>
    </div>
  );
}

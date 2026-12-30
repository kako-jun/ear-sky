import { useI18n } from "@/i18n";
import { Music, Music2, Music4 } from "lucide-react";

export default function EmptyState({ onPost }: { onPost: () => void }) {
  const t = useI18n();
  return (
    <div className="text-center py-16 space-y-5">
      <div className="relative w-fit mx-auto" aria-hidden="true">
        <img src="/icon-192.png" alt="" width={64} height={64} className="rounded-xl opacity-80" />
        {/* Floating notes (sound motif, Issue #24) — drift frozen under reduced-motion */}
        <Music2 size={18} className="animate-motif-float absolute -top-3 -left-5 text-neon-pink/50" />
        <Music size={14} className="animate-motif-float absolute top-2 -right-6 text-neon-blue/50" style={{ animationDelay: "1.2s" }} />
        <Music4 size={16} className="animate-motif-float absolute -bottom-2 -right-4 text-neon-yellow/50" style={{ animationDelay: "2.4s" }} />
      </div>
      <p className="text-white/60 text-lg font-bold">{t.feed.empty}</p>
      <p className="text-white/40 text-sm max-w-xs mx-auto leading-relaxed">
        {t.feed.emptyHint}
      </p>
      <button
        onClick={onPost}
        className="px-6 py-2 rounded-lg bg-neon-pink text-white font-bold
                   hover:brightness-110 transition-all
                   focus-visible:outline-2 focus-visible:outline-neon-blue focus-visible:outline-offset-2"
      >
        {t.feed.emptyAction}
      </button>
    </div>
  );
}

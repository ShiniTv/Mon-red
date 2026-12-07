import React, { useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { api } from '../../api/client';
import type { KnowledgeArticle } from '../../types';

function parseTags(raw: string): string[] {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.map(String).filter(Boolean) : [];
  } catch {
    return [];
  }
}

export function KnowledgeHints({
  deviceId,
  deviceType,
  limit = 5,
}: {
  deviceId?: string | null;
  deviceType?: string | null;
  limit?: number;
}) {
  const [articles, setArticles] = useState<KnowledgeArticle[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const rows = await api.listKnowledge({
          device_id: deviceId || undefined,
          device_type: !deviceId && deviceType ? deviceType : undefined,
        });
        if (!cancelled) setArticles(rows.slice(0, limit));
      } catch {
        if (!cancelled) setArticles([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [deviceId, deviceType, limit]);

  if (articles.length === 0) return null;

  return (
    <section className="space-y-2">
      <h3 className="text-xs font-semibold inline-flex items-center gap-1.5">
        <BookOpen className="w-3.5 h-3.5 text-[var(--text-muted)]" />
        Conocimiento útil
      </h3>
      <div className="rounded-xl surface-card divide-y divide-[var(--border-hairline)]">
        {articles.map((a) => {
          const open = openId === a.id;
          const tags = parseTags(a.tags_json);
          return (
            <div key={a.id} className="text-xs">
              <button
                type="button"
                onClick={() => setOpenId(open ? null : a.id)}
                className="w-full px-3.5 py-2 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <div className="font-medium">{a.title}</div>
                <div className="text-[10px] text-[var(--text-muted)] mt-0.5 flex flex-wrap gap-x-2">
                  {a.vendor && <span>{a.vendor}</span>}
                  {a.device_type && <span className="font-mono-num">{a.device_type}</span>}
                  {tags.slice(0, 3).map((t) => (
                    <span key={t}>{t}</span>
                  ))}
                </div>
              </button>
              {open && (
                <pre className="px-3.5 pb-3 text-[11px] font-mono-num whitespace-pre-wrap break-words text-[var(--text-secondary)] max-h-56 overflow-auto">
                  {a.body}
                </pre>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

import { Link } from "@tanstack/react-router";
import { t } from "@/i18n";
import { useApp } from "@/state/store";
import { storyLines } from "@/lib/story";
import { localDate } from "@/lib/time";
import { nameOf } from "@/lib/view";
import { StoryEntryView } from "@/components/StoryEntry";

export function KeepsakeScreen() {
  const view = useApp((s) => s.view);
  if (!view) return <main className="page"><p className="muted">{t("loading")}</p></main>;
  const lines = storyLines(view); // oldest first, like a book
  const a = nameOf(view, 0, t("who.partner"));
  const b = nameOf(view, 1, t("who.partner"));
  return (
    <main className="page keepsake">
      <div className="keepsake-actions no-print stack">
        <Link to="/story" className="btn btn-quiet">
          {t("keepsake.back")}
        </Link>
        <p className="muted">{t("keepsake.help")}</p>
        <button type="button" className="btn btn-primary" onClick={() => window.print()}>
          {t("keepsake.save")}
        </button>
      </div>
      <article className="paper-sheet">
        <header className="keepsake-head">
          <p className="eyebrow">{t("keepsake.eyebrow")}</p>
          <h1 className="display">{t("keepsake.title", { a, b })}</h1>
          <p className="muted">{t("keepsake.dates", { from: localDate(view.createdAt), to: localDate(lines.at(-1)?.at ?? view.createdAt) })}</p>
        </header>
        {lines.length === 0 && <p className="muted">{t("story.empty")}</p>}
        <ol className="entries">
          {lines.map((l) => (
            <StoryEntryView key={l.seq} line={l} view={view} interactive={false} />
          ))}
        </ol>
        <footer className="keepsake-foot small muted">{t("keepsake.foot")}</footer>
      </article>
    </main>
  );
}

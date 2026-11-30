import { Link } from "@tanstack/react-router";
import { t } from "@/i18n";
import { useApp } from "@/state/store";
import { storyLines } from "@/lib/story";
import { localDate } from "@/lib/time";
import { StoryEntryView } from "@/components/StoryEntry";
import { isReadOnly } from "@/lib/view";

export function StoryScreen() {
  const view = useApp((s) => s.view);
  if (!view) return <main className="page"><p className="muted">{t("loading")}</p></main>;
  const lines = storyLines(view);
  const groups: { day: string; items: typeof lines }[] = [];
  for (const l of lines) {
    const day = localDate(l.at);
    const g = groups[groups.length - 1];
    if (g && g.day === day) g.items.push(l);
    else groups.push({ day, items: [l] });
  }
  return (
    <main className="page narrow stack-lg story">
      <header className="stack">
        <h1 className="display">{t("story.title")}</h1>
        <p className="muted">{t("story.sub")}</p>
        <Link to="/keepsake" className="btn">
          {t("story.keepsake")}
        </Link>
      </header>
      {lines.length === 0 && <p className="card muted">{t("story.empty")}</p>}
      {groups
        .slice()
        .reverse()
        .map((g) => (
          <section key={g.day} aria-label={g.day} className="stack">
            <h2 className="day-head hand">{g.day}</h2>
            <ol className="entries">
              {g.items
                .slice()
                .reverse()
                .map((l) => (
                  <StoryEntryView key={l.seq} line={l} view={view} interactive={!isReadOnly(view)} />
                ))}
            </ol>
          </section>
        ))}
    </main>
  );
}

import { t } from "@/i18n";
import { useApp } from "@/state/store";
import { isReadOnly } from "@/lib/view";
import { PostcardsSection } from "@/components/Postcards";

export function PostcardsScreen() {
  const view = useApp((s) => s.view);
  if (!view) return <main className="page"><p className="muted">{t("loading")}</p></main>;
  return (
    <main className="page narrow stack-lg">
      <header className="stack-sm">
        <h1 className="display">{t("postcards.title")}</h1>
        <p className="lede">{t("postcards.sub")}</p>
      </header>
      <PostcardsSection view={view} readOnly={isReadOnly(view)} />
    </main>
  );
}

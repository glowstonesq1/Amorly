import { createFileRoute } from "@tanstack/react-router";
import { GAME_TYPES, type GameType } from "@amorly/engine";
import { StartGame } from "@/components/arcade/StartGame";

export const Route = createFileRoute("/games/new")({
  validateSearch: (s: Record<string, unknown>): { type?: GameType } =>
    GAME_TYPES.includes(s.type as GameType) ? { type: s.type as GameType } : {},
  component: function NewGame() {
    const { type } = Route.useSearch();
    return <StartGame initial={type} />;
  },
});

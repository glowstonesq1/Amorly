import { createFileRoute } from "@tanstack/react-router";
import { GameScreen } from "@/components/arcade/GameScreen";

export const Route = createFileRoute("/games/$gameId")({
  component: function Game() {
    const { gameId } = Route.useParams();
    return <GameScreen id={gameId} />;
  },
});

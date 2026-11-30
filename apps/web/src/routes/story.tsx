import { createFileRoute } from "@tanstack/react-router";
import { StoryScreen } from "@/screens/StoryScreen";

export const Route = createFileRoute("/story")({ component: StoryScreen });

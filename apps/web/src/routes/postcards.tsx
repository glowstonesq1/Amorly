import { createFileRoute } from "@tanstack/react-router";
import { PostcardsScreen } from "@/screens/PostcardsScreen";

export const Route = createFileRoute("/postcards")({ component: PostcardsScreen });

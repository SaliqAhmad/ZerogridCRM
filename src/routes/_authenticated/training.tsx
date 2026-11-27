import { LearningLayout } from "@/components/app/learning-layout";
import { createFileRoute } from "@tanstack/react-router";
import { GraduationCap } from "lucide-react";

export const Route = createFileRoute("/_authenticated/training")({
  component: () => <LearningLayout title="Training" icon={GraduationCap} />,
});

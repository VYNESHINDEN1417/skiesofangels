import { createFileRoute } from "@tanstack/react-router";
import { GameRoot } from "@/game/GameRoot";

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Mustang Skies — P-51 Flight Game" },
      {
        name: "description",
        content: "Fly a P-51 Mustang with tilt controls through a low-poly world of mountains, forests and lakes.",
      },
      { property: "og:title", content: "Mustang Skies — P-51 Flight Game" },
      {
        property: "og:description",
        content: "Tilt your phone to fly a P-51 Mustang: loops, rolls, landings and mountain valleys.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: GameRoot,
});

import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CDC Board",
    short_name: "CDC Board",
    description: "IIT Kharagpur CDC notices and job openings, kept fresh by students.",
    start_url: "/",
    display: "standalone",
    background_color: "#f7f4ee",
    theme_color: "#8b1e2d",
    icons: [
      { src: "/icons/icon-48.png", sizes: "48x48", type: "image/png" },
      { src: "/icons/icon-128.png", sizes: "128x128", type: "image/png" },
    ],
  };
}
